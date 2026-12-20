import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  getAppEnvironment,
  setAppEnvironment
} from '../../../../../shared/app-lifecycle/app-environment'
import { codexProviderHome } from '../../../../codex/providers/codex-provider-paths'
import { initOrcaProfilePaths } from '../../../../orca-profiles/profile-storage-paths'
import { readWorkerTranscript } from './worker-transcript-read'

it('only decodes the worker’s bound transcript when two Codex providers reuse a session ID', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orcax-worker-transcript-'))
  const app = getAppEnvironment()
  const sessionId = '11111111-1111-4111-8111-111111111111'
  const agent = 'codex-third-party'
  try {
    setAppEnvironment({
      ...app,
      getPath: (name) => join(root, name === 'home' ? 'home' : 'profile')
    })
    initOrcaProfilePaths()
    const write = async (id: string) => {
      const dir = join(codexProviderHome(id), 'sessions', '2026', '01', '01')
      await mkdir(dir, { recursive: true })
      const path = join(dir, `rollout-2026-01-01T00-00-00-${sessionId}.jsonl`)
      const line = JSON.stringify({
        timestamp: '2026-01-01T00:00:00Z',
        type: 'event_msg',
        payload: { type: 'agent_message', message: `answer from ${id}` }
      })
      await writeFile(path, `${line}\n`)
      return path
    }
    const alpha = await write('alpha')
    const beta = await write('beta')
    const bound = { agent, sessionId, codexProviderId: 'alpha' } as const
    await expect(readWorkerTranscript(bound)).resolves.toMatchObject({
      ok: true,
      messages: [{ role: 'assistant', blocks: [{ text: 'answer from alpha' }] }]
    })
    await expect(readWorkerTranscript({ ...bound, transcriptPath: beta })).resolves.toMatchObject({
      ok: false
    })
    await expect(
      readWorkerTranscript({ agent, sessionId, transcriptPath: alpha })
    ).resolves.toMatchObject({ ok: false })
  } finally {
    setAppEnvironment(app)
    initOrcaProfilePaths()
    await rm(root, { recursive: true, force: true })
  }
})
