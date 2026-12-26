import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { LibraryEntry, LibraryIds } from '../../../shared/skills/library/skill-library'
import { getProjectHostSetupWorktreeMeta } from '../../../shared/project/host-setup/project-host-setup-lookup'
import { isRepoOnCatalogHost } from '../../../shared/execution-host/execution-host'
import type { Repo } from '../../../shared/repository/repo-types'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { durableWriteTempPath, writeFileDurable } from '../../filesystem/durable-file-write'
import {
  acquireSkillInstallLock,
  skillInstallLockPath
} from '../transaction-state/skill-install-lock'

const schema = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    entries: z.array(LibraryEntry).max(512),
    defaults: z.record(z.string(), LibraryIds),
    workspaces: z.record(z.string(), LibraryIds)
  })
)
export type LibraryState = z.infer<typeof schema>
type Storage = Pick<RuntimeStore, 'getProfileStorageDirectory' | 'getProjectHostSetups'>

export function libraryDirectory(store: Storage): string {
  const profile = store.getProfileStorageDirectory?.()
  if (!profile) {
    throw new Error('Skill library storage unavailable')
  }
  return join(profile, 'skill-library')
}

export function libraryProjectKey(store: Storage, repo: Repo): string {
  const setup = getProjectHostSetupWorktreeMeta(store.getProjectHostSetups?.() ?? [], repo)
  return `project:${repo.workspaceProjectId ?? setup.projectId ?? repo.id}`
}

export async function readLibrary(root: string): Promise<LibraryState> {
  try {
    return schema.parse(JSON.parse(await readFile(join(root, 'library.json'), 'utf8')))
  } catch (error) {
    if (errnoCodeOrUnknown(error) !== 'ENOENT') {
      throw error
    }
    return { version: 1, entries: [], defaults: {}, workspaces: {} }
  }
}

export async function changeLibrary(
  root: string,
  apply: (state: LibraryState) => void
): Promise<void> {
  await mkdir(root, { recursive: true, mode: 0o700 })
  const path = join(root, 'library.json')
  const release = await acquireSkillInstallLock({ path: skillInstallLockPath(root, path) })
  try {
    const state = await readLibrary(root)
    apply(state)
    await writeFileDurable(
      durableWriteTempPath(path),
      path,
      JSON.stringify(schema.parse(state)),
      0o600
    )
  } finally {
    await release().catch((error) => console.warn('[skill-library] Lock release failed', error))
  }
}

export function saveSelection(
  state: LibraryState,
  field: 'defaults' | 'workspaces',
  key: string,
  ids: string[],
  previous?: string[]
): void {
  const selected = [...new Set(LibraryIds.parse(ids))].sort()
  const current = state[field][key] ?? []
  if (previous && JSON.stringify(current) !== JSON.stringify([...previous].sort())) {
    throw new Error('Skills changed. Reload the list and try again.')
  }
  if (selected.some((id) => !state.entries.some((entry) => entry.id === id))) {
    throw new Error('A skill is no longer available. Refresh the selection.')
  }
  if (selected.length) {
    state[field][key] = selected
  } else {
    delete state[field][key]
  }
}

export async function initializeWorkspaceSkills(
  store: Storage,
  project: Repo | string,
  instanceId: string,
  requested?: string[]
): Promise<void> {
  if (
    !store.getProfileStorageDirectory ||
    (typeof project !== 'string' && !isRepoOnCatalogHost(project))
  ) {
    return
  }
  const root = libraryDirectory(store)
  const key = typeof project === 'string' ? `group:${project}` : libraryProjectKey(store, project)
  const ids = requested ?? (await readLibrary(root)).defaults[key]
  if (!ids?.length) {
    return
  }
  const workspace = typeof project === 'string' ? `folder:${instanceId}` : `instance:${instanceId}`
  await changeLibrary(root, (state) =>
    saveSelection(state, 'workspaces', workspace, requested ?? state.defaults[key] ?? [])
  )
}
