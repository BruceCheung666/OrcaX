import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import {
  getAppEnvironment,
  setAppEnvironment
} from '../../../../shared/app-lifecycle/app-environment'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import { initOrcaProfilePaths } from '../../../orca-profiles/profile-storage-paths'
import { bindCodexProviderProcess } from '../../../ipc/pty/spawn/codex-provider-process'
import type { PtySpawnOptions } from '../../../providers/pty/provider-contract'
import * as codex from '../../../codex-cli/command'
import {
  codexProviderHome,
  CODEX_PROVIDER_KEY_ENV
} from '../../../codex/providers/codex-provider-runtime'
import { prepareCodexProviderDaemonRelay } from '../../../codex/providers/codex-provider-daemon'
import { createDaemonPtyEnvironment } from '../../pty-subprocess/spawn-environment'
import { createPtyShellLaunchPlan } from '../../pty-subprocess/shell-launch-plan'
import { PROTOCOL_VERSION } from '../../protocol/daemon-protocol-version'
import { prepareDaemonCodexProcess } from './daemon-codex-process'

it('isolates the actual PTY across the host and daemon even with official Codex disabled', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-codex-pty-'))
  const app = getAppEnvironment()
  const quit: (() => void)[] = []
  let lease: { dispose(): void } | undefined
  try {
    setAppEnvironment({
      ...app,
      getPath: (name) => join(root, name),
      onWillQuit: (callback) => quit.push(callback)
    })
    initOrcaProfilePaths()
    vi.spyOn(codex, 'resolveCodexCommandForSpawn').mockResolvedValue(process.execPath)
    vi.stubEnv('BLUE_TEST_PROVIDER_AUTH', 'host-only-fixture')
    vi.stubEnv('OPENAI_API_KEY', 'wrong-official-fixture')
    const settings = getDefaultSettings(join(root, 'home'))
    settings.agentStatusHooksEnabled = false
    settings.agentWorkspaceTrustEnabled = false
    settings.disabledTuiAgents = ['codex']
    settings.codexProviders = [
      {
        id: 'blue',
        name: 'Blue',
        model: 'local/model',
        models: [],
        enabled: true,
        apiKeyEnv: 'BLUE_TEST_PROVIDER_AUTH',
        baseUrl: 'https://example.test/v1'
      }
    ]
    const args = {
      cols: 80,
      rows: 24,
      launchAgent: 'codex-third-party',
      codexProviderId: 'blue'
    } as const
    const opts: PtySpawnOptions = {
      ...args,
      cwd: root,
      env: { CODEX_HOME: join(root, 'other'), BLUE_TEST_PROVIDER_AUTH: 'viewer-fixture' }
    }
    bindCodexProviderProcess(
      {
        args,
        env: opts.env,
        getSettings: () => settings,
        preAdoptedStablePane: false,
        codexRuntime: 'host',
        expectedWslDistro: null,
        cwd: root,
        store: undefined
      },
      'codex --no-daemon -- "literal ; env"',
      'posix',
      opts
    )
    const context = { opts, attachOnly: false, effectiveCwd: root, wslDistro: undefined }
    await expect(prepareDaemonCodexProcess(context, 75)).rejects.toMatchObject({
      i18nKey: 'codexProviders.terminal.isolationUnavailable'
    })
    const child = await prepareDaemonCodexProcess(context, PROTOCOL_VERSION)
    if (!child) {
      throw new Error('Expected a direct PTY child')
    }
    const request = {
      ...args,
      sessionId: 'pane',
      env: child.env,
      codexProviderProgram: { program: child.program, args: child.args }
    }
    const env = createDaemonPtyEnvironment(request)
    const launch = createPtyShellLaunchPlan({ ...request, cwd: root }, env)
    const ticket = env[CODEX_PROVIDER_KEY_ENV]
    lease = await prepareCodexProviderDaemonRelay('blue', env, launch.shellArgs)
    expect(env[CODEX_PROVIDER_KEY_ENV]).toBeTruthy()
    expect(env[CODEX_PROVIDER_KEY_ENV]).not.toBe(ticket)
    expect(env.CODEX_HOME).toBe(codexProviderHome('blue'))
    expect(launch.shellArgs.slice(-5)).toEqual([
      '-m',
      'local/model',
      '--no-daemon',
      '--',
      'literal ; env'
    ])
    const serialized = JSON.stringify({ request, env, launch })
    expect(
      ['host-only-fixture', 'wrong-official-fixture', 'viewer-fixture'].some((value) =>
        serialized.includes(value)
      )
    ).toBe(false)
    expect(JSON.stringify(opts).includes(ticket)).toBe(false)
    settings.codexProviders = []
    await expect(prepareDaemonCodexProcess(context, PROTOCOL_VERSION)).rejects.toThrow()
  } finally {
    lease?.dispose()
    for (const callback of quit) {
      callback()
    }
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    setAppEnvironment(app)
    initOrcaProfilePaths()
    await rm(root, { recursive: true, force: true })
  }
})
