import { link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getAppEnvironment, setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { codexProviderHome } from '../../codex/providers/codex-provider-paths'
import { initOrcaProfilePaths } from '../../orca-profiles/profile-storage-paths'
import { resolveSessionFilePath } from '../session-file-resolver'
import { codexHistorySources } from '../transcript-history/codex/codex-rollout-history-source'

it('pins a terminal transcript to its provider when thread IDs collide and refuses foreign paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orcax-provider-transcript-'))
  const app = getAppEnvironment()
  const thread = '11111111-1111-4111-8111-111111111111'
  const agent = 'codex-third-party'
  try {
    setAppEnvironment({
      ...app,
      getPath: (name) => join(root, name === 'home' ? 'home' : 'profile')
    })
    initOrcaProfilePaths()
    const pathFor = async (id: string) => {
      const dir = join(codexProviderHome(id), 'sessions', '2026', '01', '01')
      await mkdir(dir, { recursive: true })
      const path = join(dir, `rollout-2026-01-01T00-00-00-${thread}.jsonl`)
      await writeFile(path, id)
      return path
    }
    const alpha = await pathFor('alpha')
    const beta = await pathFor('beta')
    const options = {
      codexProviderId: 'alpha',
      codexSessionsDirs: [join(codexProviderHome('beta'), 'sessions')]
    }
    expect(await readFile((await resolveSessionFilePath(agent, thread, options))!, 'utf8')).toBe(
      'alpha'
    )
    expect(await resolveSessionFilePath(agent, thread, { filePath: alpha })).toBeNull()
    expect(await resolveSessionFilePath('codex', thread, { transcriptPath: alpha })).toBeNull()
    expect(await resolveSessionFilePath('codex', thread, { filePath: alpha })).toBeNull()
    expect(await resolveSessionFilePath(agent, thread, { ...options, filePath: beta })).toBeNull()
    expect(
      await resolveSessionFilePath(agent, thread, { ...options, transcriptPath: beta })
    ).toBeNull()
    const archived = join(codexProviderHome('alpha'), 'archived_sessions')
    await mkdir(archived)
    const parent = '22222222-2222-4222-8222-222222222222'
    const path = join(archived, `rollout-2026-01-01T00-00-00-${parent}.jsonl`)
    await link(beta, path)
    const history = await codexHistorySources(alpha, options.codexSessionsDirs, 'alpha')
    await expect(history.resolve(parent)).rejects.toThrow()
    await rm(path)
    await writeFile(path, 'archived')
    const valid = await codexHistorySources(alpha, options.codexSessionsDirs, 'alpha')
    expect(await readFile(await valid.resolve(parent), 'utf8')).toBe('archived')
    await rm(alpha)
    expect(await resolveSessionFilePath(agent, thread, options)).toBeNull()
  } finally {
    setAppEnvironment(app)
    initOrcaProfilePaths()
    await rm(root, { recursive: true, force: true })
  }
})
