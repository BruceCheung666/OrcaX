import { writeAiVaultSessionHandoffSnapshot } from '../session-handoff-snapshot'
import {
  readAiVaultSessionTitlesFromFiles,
  type CachedAiVaultSessionTitle
} from '../session-titles/session-title-file-reader'
import {
  aiVaultSessionTitleKey,
  type AiVaultSessionTitleRequest
} from '#shared/ai-vault/contracts/ai-vault-session-title'
import { cacheServiceTitle } from '../scan-service/session-scanner-service-title-cache'
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  buildAiVaultForkStartup,
  buildAiVaultLocalResumeStartup
} from '#shared/ai-vault/resume/ai-vault-resume-startup'
import { codexProviderHome } from '../../codex-provider-access/codex-provider-paths'
import {
  configureRuntimeAiVaultSessionSources,
  resetAiVaultSessionSourcesForTests
} from './ai-vault-session-sources-registry'
import { assertCodexHistoryResume, codexProviderSessionsDirs } from './codex-provider-history'

let root: string
vi.mock('../../codex-provider-access/codex-provider-paths', async () => ({
  ...(await import('../../codex-provider-access/codex-provider-files')),
  codexProviderHome: (id: string) => join(root, 'profile', 'codex-providers', id)
}))

const baseUrl = 'https://example.test/v1'
const sessionId = '019f0000-1111-7222-8333-444444444444'
const rollout = `rollout-2026-05-01T10-00-00-${sessionId}.jsonl`
const session = {
  agent: 'codex-third-party' as const,
  sessionId,
  codexProviderId: 'alpha',
  accountHome: { kind: 'codex-third-party' as const, codexProviderId: 'alpha' },
  executionHostId: 'local' as const,
  codexHome: null,
  cwd: '/repo'
}
const sessions = (id: string) => join(codexProviderHome(id), 'sessions')
const marker = (id: string) => join(dirname(codexProviderHome(id)), '.private', `${id}.binding`)

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'provider-history-'))
  await mkdir(dirname(marker('alpha')), { recursive: true })
  for (const id of ['alpha', 'beta', 'removed']) {
    await mkdir(sessions(id), { recursive: true })
    await writeFile(marker(id), JSON.stringify({ id, baseUrl }))
    await writeFile(join(sessions(id), rollout), '{}\n')
  }
  configureRuntimeAiVaultSessionSources({
    getSettings: () => ({
      defaultCodexProviderId: 'alpha',
      codexProviders: ['alpha', 'beta'].map((id) => ({
        id,
        baseUrl,
        enabled: id === 'alpha',
        name: id,
        model: 'model',
        models: []
      }))
    })
  })
})

afterEach(async () => {
  resetAiVaultSessionSourcesForTests()
  await rm(root, { recursive: true, force: true })
})

it('requires an owned directory and matching marker, including after disabling or removing a provider', async () => {
  await mkdir(sessions('unbound'), { recursive: true })
  await mkdir(sessions('mismatch'), { recursive: true })
  await writeFile(marker('mismatch'), JSON.stringify({ id: 'alpha', baseUrl }))
  await symlink(
    codexProviderHome('beta'),
    codexProviderHome('alias'),
    process.platform === 'win32' ? 'junction' : 'dir'
  )
  await writeFile(marker('alias'), JSON.stringify({ id: 'alias', baseUrl }))
  await mkdir(sessions('foreign'), { recursive: true })
  const foreign = join(root, 'foreign')
  await writeFile(foreign, JSON.stringify({ id: 'foreign', baseUrl }))
  await link(foreign, marker('foreign'))
  expect(await codexProviderSessionsDirs()).toEqual([
    sessions('alpha'),
    sessions('beta'),
    sessions('removed')
  ])
})

it('rejects cross-provider paths and unlaunchable bindings even when the default has the same thread', async () => {
  const resume = (codexProviderId: string | undefined, id: string) =>
    assertCodexHistoryResume({ ...session, codexProviderId, filePath: join(sessions(id), rollout) })
  await expect(resume('alpha', 'alpha')).resolves.toBeUndefined()
  await expect(resume('alpha', 'beta')).rejects.toThrow()
  await expect(resume('beta', 'beta')).rejects.toThrow()
  await expect(resume('removed', 'removed')).rejects.toThrow()
  await expect(resume(undefined, 'alpha')).rejects.toThrow()
  await writeFile(
    marker('alpha'),
    JSON.stringify({ id: 'alpha', baseUrl: 'https://new.example.test' })
  )
  await expect(resume('alpha', 'alpha')).rejects.toThrow()
  await writeFile(marker('alpha'), JSON.stringify({ id: 'alpha', baseUrl }))
  await link(join(sessions('alpha'), rollout), join(root, 'hardlink'))
  await expect(resume('alpha', 'alpha')).rejects.toThrow()
})

it('pins both launch modes and rejects competing identities or clipboard launches', () => {
  const args = {
    host: { platform: 'linux' as const, liveShell: undefined, codexHome: null },
    settings: null,
    session,
    embedCwd: false
  }
  for (const startup of [buildAiVaultLocalResumeStartup(args), buildAiVaultForkStartup(args)]) {
    expect(startup?.codexProviderId).toBe('alpha')
    expect(startup?.launchConfig?.codexProviderId).toBe('alpha')
  }
  expect(() =>
    buildAiVaultForkStartup({ ...args, session: { ...session, codexProviderId: 'beta' } })
  ).toThrow()
  expect(() =>
    buildAiVaultLocalResumeStartup({ ...args, session: { ...session, codexProviderId: undefined } })
  ).toThrow()
  expect(() => buildAiVaultLocalResumeStartup({ ...args, embedCwd: true })).toThrow()
})

it('isolates named titles in the file reader and its id-only cache', async () => {
  const requests = ['alpha', 'beta'].map((id) => ({
    agent: 'codex-third-party' as const,
    codexProviderId: id,
    sessionId,
    transcriptPath: join(sessions(id), rollout)
  }))
  for (const id of ['alpha', 'beta']) {
    await writeFile(
      join(codexProviderHome(id), 'session_index.jsonl'),
      `${JSON.stringify({ id: sessionId, thread_name: `Title ${id}` })}\n`
    )
  }
  const index = new Map<string, CachedAiVaultSessionTitle>()
  const expected = [
    { codexProviderId: 'alpha', title: 'Title alpha' },
    { codexProviderId: 'beta', title: 'Title beta' }
  ]
  const cache = {
    get: (entry: AiVaultSessionTitleRequest) => index.get(aiVaultSessionTitleKey(entry)) ?? null,
    set: (entry: CachedAiVaultSessionTitle) => cacheServiceTitle(index, entry)
  }
  expect((await readAiVaultSessionTitlesFromFiles(requests, { cache })).titles).toMatchObject(
    expected
  )
  const idOnly = requests.map(({ transcriptPath: _path, ...request }) => request)
  expect((await readAiVaultSessionTitlesFromFiles(idOnly, { cache })).titles).toMatchObject(
    expected
  )
})

it('hands off only the original provider’s own file, even after removing its settings', async () => {
  const filePath = join(sessions('removed'), rollout)
  const handoff = (codexProviderId: string) =>
    writeAiVaultSessionHandoffSnapshot({ ...session, filePath, codexProviderId })
  expect((await handoff('removed')).transcriptPath).toBeTruthy()
  expect(await handoff('alpha')).toEqual({})
})
