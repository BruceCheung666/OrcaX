import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentCliReleaseSource } from './agent-cli-latest-release'

const { findOwnAgentCli } = vi.hoisted(() => ({ findOwnAgentCli: vi.fn() }))

vi.mock('./agent-cli-own-install', () => ({ findOwnAgentCli }))
vi.mock('../native-chat/agent-model-catalog/agent-model-catalog-input-stamp', () => ({
  agentModelCatalogInputStamp: async () => 'launcher'
}))
vi.mock('../native-chat/agent-model-catalog/agent-model-catalog-store', () => ({
  agentModelCatalogStore: { expireLaunchScopes: () => {} }
}))
vi.mock('./agent-cli-latest-release', () => ({
  invalidateAgentCliReleaseCache: () => {},
  // A version mismatch would mask a clean exit in the process cleanup cases.
  latestAgentCliRelease: async (source: AgentCliReleaseSource) =>
    source.kind === 'claude-npm' ? '2.0.0' : null
}))
vi.mock('./agent-cli-model-requirements', () => ({
  readSplitModelsNeedingCliUpdate: async () => ({ reachable: [], channelLagged: [] }),
  refreshModelRequirementsOnDemand: async () => ({ list: { models: [] }, changed: false })
}))

import { runAgentCliUpdate } from './agent-cli-update-service'
import { runAgentCliUpdater } from './agent-cli-updater-process'

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agent-cli-update-timeout-'))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

function readPids() {
  const pids = readFileSync(join(dir, 'pids'), 'utf8').trim().split(' ').map(Number)
  if (pids.length !== 2 || !pids.every((pid) => Number.isSafeInteger(pid) && pid > 1)) {
    throw new Error('Waiting for the updater to write both process IDs')
  }
  return pids
}

afterEach(() => {
  vi.useRealTimers()
  // A failed run must not leave the fake updater behind.
  try {
    for (const pid of readPids()) {
      if (alive(pid)) {
        process.kill(pid, 'SIGKILL')
      }
    }
  } catch {
    // It never started.
  }
  rmSync(dir, { recursive: true, force: true })
})

async function startFakeUpdater(body: string, realPath?: string) {
  const program = join(dir, 'claude')
  writeFileSync(
    program,
    [
      '#!/bin/sh',
      `if [ "$1" = "--version" ]; then cat '${join(dir, 'version')}' 2>/dev/null || echo "1.0.0"; exit 0; fi`,
      // A child that keeps the updater's output open for good.
      `sleep 100000 & echo "$$ $!" > '${join(dir, 'pids')}'`,
      body
    ].join('\n')
  )
  chmodSync(program, 0o755)
  findOwnAgentCli.mockResolvedValue({
    program,
    realPath: realPath ?? program,
    env: { PATH: process.env.PATH ?? '' },
    command: 'claude',
    version: { prefixArgs: [], env: { PATH: process.env.PATH ?? '' } }
  })
  const done = runAgentCliUpdate('claude', {})
  // Wait for the real --version probe and spawn before fast-forwarding the updater.
  const [updater, child] = await vi.waitFor(readPids, { timeout: 5_000 })
  return { done, updater, child }
}

describe('runAgentCliUpdate', () => {
  it.skipIf(process.platform === 'win32')(
    'stops an updater that goes silent and never exits, and fails the update',
    async () => {
      const { done, updater, child } = await startFakeUpdater('wait')
      expect(alive(updater)).toBe(true)
      expect(alive(child)).toBe(true)
      vi.advanceTimersByTime(4 * 60_000)
      expect((await done).ok).toBe(false)
      expect(alive(updater)).toBe(false)
      expect(alive(child)).toBe(false)
    },
    30_000
  )

  it.skipIf(process.platform === 'win32')(
    'stops the child holding the output after the updater exits',
    async () => {
      const { done, updater, child } = await startFakeUpdater('exit 0')
      await vi.waitFor(() => expect(alive(updater)).toBe(false), { timeout: 5_000 })
      expect(alive(child)).toBe(true)
      vi.advanceTimersByTime(10_000)
      expect((await done).ok).toBe(false)
      expect(alive(child)).toBe(false)
    },
    30_000
  )

  it.skipIf(process.platform === 'win32')(
    'lets an npm install stay silent past the idle stop and finish',
    async () => {
      const { done, updater } = await startFakeUpdater(
        [
          'kill $!',
          'while [ ! -e "${0%/*}/released" ]; do sleep 0.02; done',
          'echo "2.0.0" > "${0%/*}/version"'
        ].join('\n'),
        '/usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js'
      )
      vi.advanceTimersByTime(4 * 60_000)
      expect(alive(updater)).toBe(true)
      writeFileSync(join(dir, 'released'), '')
      expect(await done).toEqual({ ok: true })
    },
    30_000
  )

  it.skipIf(process.platform === 'win32')(
    'stops an updater without an idle stop at the hard limit it was given',
    async () => {
      const done = runAgentCliUpdater({
        program: '/bin/sh',
        args: ['-c', `sleep 100000 & echo "$$ $!" > '${join(dir, 'pids')}'; wait`],
        cwd: dir,
        env: { PATH: process.env.PATH ?? '' },
        valid: () => true,
        onStart: () => {},
        idleStop: false,
        timeoutMs: 10_000
      })
      const [updater, child] = await vi.waitFor(readPids, { timeout: 5_000 })
      vi.advanceTimersByTime(15_000)
      const result = await done
      expect(result.timedOut).toBe(true)
      expect(alive(updater)).toBe(false)
      expect(alive(child)).toBe(false)
    },
    30_000
  )
})
