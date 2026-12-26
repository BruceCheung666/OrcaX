import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile, link, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import '../../../shared/worktree/identity'
import {
  closeTestStores,
  createStore,
  makeRepo,
  testState
} from '../../persistence/persistence-test-harness'
import { registerWorkspace } from '../../runtime/workspaces/creation/register-workspace'
import {
  changeLibrary,
  libraryDirectory,
  libraryProjectKey,
  readLibrary,
  saveSelection
} from './library-store'
import { importLibrary, previewLibrary, removeLibraryEntry } from './library-import'
import { libraryView, scopeTarget } from './library-scope'
import { libraryChatSkills } from './library-chat'
import { discoverSkills } from '../discovery/skill-native-discovery'
import { initOrcaProfilePaths } from '../../orca-profiles/profile-storage-paths'
import { codexProviderHome } from '../../codex/providers/codex-provider-paths'

beforeEach(async () => {
  testState.dir = await mkdtemp(join(tmpdir(), 'orcax-skill-library-'))
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await closeTestStores()
  await rm(testState.dir, { recursive: true, force: true })
})

const skill = (description: string) =>
  `---\nname: release-notes\ndescription: ${description}\n---\n`

it('keeps project skill roots out of global and other projects’ discovery', async () => {
  const home = join(testState.dir, 'home')
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  const store = createStore()
  for (const name of ['home', 'alpha', 'beta']) {
    const path = join(testState.dir, name)
    const folder = join(path, '.claude', 'skills', name)
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'SKILL.md'), skill(name).replace('release-notes', name))
    if (name !== 'home') {
      store.addRepo(makeRepo({ id: name, path }))
    }
  }
  const roots = { claude: join(home, '.claude', 'skills') }
  const global = await libraryView(store, { kind: 'global' }, roots)
  const project = await libraryView(store, { kind: 'project', repoId: 'alpha' }, roots)
  const names = (view: typeof global) =>
    view.automatic.skills
      .filter((item) => item.rootPath.startsWith(testState.dir))
      .map((item) => [item.name, item.sourceKind])
      .sort()
  expect(names(global)).toEqual([['home', 'home']])
  expect(names(project)).toEqual([
    ['alpha', 'repo'],
    ['home', 'home']
  ])
})

it('keeps Codex provider skills and name conflicts scoped to their enabled provider', async () => {
  const home = join(testState.dir, 'home')
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  const store = createStore()
  initOrcaProfilePaths()
  store.updateSettings({
    codexProviders: ['alpha', 'beta', 'disabled', 'unused'].map((id) => ({
      id,
      name: `Provider ${id}`,
      enabled: id !== 'disabled',
      baseUrl: 'https://example.com/v1',
      model: 'test',
      models: [],
      shareSkills: false
    })),
    defaultCodexProviderId: 'alpha'
  })
  for (const id of ['alpha', 'beta', 'disabled', 'removed']) {
    const root = join(codexProviderHome(id), 'skills')
    const bundled = join(root, '.system', 'review')
    await mkdir(bundled, { recursive: true })
    await writeFile(join(bundled, 'SKILL.md'), skill(id).replace('release-notes', 'review'))
    if (id === 'alpha') {
      await mkdir(join(root, 'release-notes'))
      await writeFile(join(root, 'release-notes', 'SKILL.md'), skill('native'))
    }
  }
  const repo = makeRepo({ id: 'project', kind: 'folder', path: join(testState.dir, 'project') })
  await mkdir(repo.path)
  store.addRepo(repo)
  const library = libraryDirectory(store)
  const source = { kind: 'directory' as const, location: join(testState.dir, 'source') }
  await mkdir(source.location)
  await writeFile(join(source.location, 'SKILL.md'), skill('library'))
  await importLibrary(library, { source, choices: await previewLibrary(library, { source }) })
  const { worktreeId } = await registerWorkspace({
    store,
    repo,
    source: 'desktop',
    request: { name: 'notes', librarySkillIds: [(await readLibrary(library)).entries[0].id] }
  })
  for (const scope of [
    { kind: 'global' },
    { kind: 'project', repoId: repo.id },
    { kind: 'workspace', workspaceId: worktreeId }
  ] as const) {
    const { automatic } = await libraryView(store, scope, {})
    const labels = new Map(
      automatic.sources.filter((s) => s.owner === 'codex-third-party').map((s) => [s.path, s.label])
    )
    expect(
      automatic.skills
        .filter((item) => labels.has(item.rootPath))
        .map((item) => [item.name, item.sourceKind, labels.get(item.rootPath)])
    ).toEqual([
      ['release-notes', 'home', 'Provider alpha'],
      ['review', 'bundled', 'Provider alpha'],
      ['review', 'bundled', 'Provider beta']
    ])
  }
  await expect(lstat(codexProviderHome('unused'))).rejects.toMatchObject({ code: 'ENOENT' })
  const native = await discoverSkills({ homeDir: home, cwd: repo.path, providerRootOverrides: {} })
  expect(native.skills.some((item) => item.name === 'release-notes')).toBe(false)
  const chat = (agent: string, id?: string) =>
    libraryChatSkills(store, worktreeId, agent, async () => native, id)
  expect(await chat('codex-third-party', 'alpha')).toBeNull()
  expect((await chat('codex-third-party', 'beta'))?.skills[0].description).toBe('library')
  expect((await chat('codex'))?.skills[0].description).toBe('library')
})

it('freezes defaults per folder instance and keeps a running chat on its original copy', async () => {
  const store = createStore()
  const repo = makeRepo({ id: 'one', kind: 'folder', path: join(testState.dir, 'project') })
  await mkdir(repo.path)
  store.addRepo(repo)
  const root = libraryDirectory(store)
  const source = { kind: 'directory' as const, location: join(testState.dir, 'source') }
  await mkdir(source.location)
  const update = async (description: string) => {
    await writeFile(join(source.location, 'SKILL.md'), skill(description))
    const [item] = await previewLibrary(root, { source })
    await importLibrary(root, {
      source,
      choices: [{ ...item, previousRevision: item.previous?.revision }]
    })
    return (await readLibrary(root)).entries[0]
  }
  const create = async (librarySkillIds?: string[]) =>
    (
      await registerWorkspace({
        store,
        repo,
        source: 'desktop',
        request: { name: 'notes', librarySkillIds }
      })
    ).worktreeId
  const before = await create()
  const entry = await update('first')
  const defaults = (ids: string[]) =>
    changeLibrary(root, (state) =>
      saveSelection(state, 'defaults', libraryProjectKey(store, repo), ids)
    )
  await defaults([entry.id])
  const inherited = await create()
  const optedOut = await create([])
  await defaults([])
  const chat = (id: string, agent = 'codex') =>
    libraryChatSkills(store, id, agent, (cwd) =>
      discoverSkills({ homeDir: join(testState.dir, 'empty'), repos: [], cwd, refresh: true })
    )
  expect(await chat(before)).toBeNull()
  expect(await chat(optedOut)).toBeNull()
  const scope = { kind: 'workspace' as const, workspaceId: inherited }
  expect(() => scopeTarget(store, { ...scope, instanceId: 'replaced' })).toThrow(
    'Workspace changed'
  )
  const key = scopeTarget(store, scope).workspace!
  await expect(
    changeLibrary(root, (state) => saveSelection(state, 'workspaces', key, [], []))
  ).rejects.toThrow('Skills changed')
  const running = await chat(inherited)
  const next = await update('second')
  expect(next.id).toBe(entry.id)
  const restarted = await chat(inherited)
  expect(await readFile(restarted!.skills[0].skillFilePath, 'utf8')).toBe(skill('second'))
  const native = join(repo.path, '.claude', 'skills', 'release-notes')
  await mkdir(native, { recursive: true })
  await writeFile(join(native, 'SKILL.md'), skill('native'))
  expect(await chat(inherited, 'claude')).toBeNull()
  expect((await chat(inherited))?.skills[0].description).toBe('second')
  await removeLibraryEntry(root, next)
  expect((await readLibrary(root)).workspaces).toEqual({})
  expect(await readFile(running!.skills[0].skillFilePath, 'utf8')).toBe(skill('first'))
  expect(await readFile(join(native, 'SKILL.md'), 'utf8')).toBe(skill('native'))
})

it('rejects altered or linked files between preview and publication', async () => {
  const root = join(testState.dir, 'library')
  const source = { kind: 'directory' as const, location: join(testState.dir, 'source') }
  await mkdir(source.location)
  const path = join(source.location, 'SKILL.md')
  await writeFile(path, skill('first'))
  const choices = await previewLibrary(root, { source })
  await writeFile(path, skill('changed'))
  await expect(importLibrary(root, { source, choices })).rejects.toThrow('changed')
  await link(path, join(testState.dir, 'external'))
  await expect(importLibrary(root, { source, choices })).rejects.toThrow('link')
  expect((await readLibrary(root)).entries).toEqual([])
})
