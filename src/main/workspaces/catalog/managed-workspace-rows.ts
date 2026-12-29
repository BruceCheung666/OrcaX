import { dirname, isAbsolute, resolve } from 'node:path'
import type { RepoHostTarget } from '#shared/repository/repo-host-identity'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '#shared/execution-host/execution-host'
import { normalizeRuntimePathForComparison } from '#shared/file-access/cross-platform-path'
import type { Repo } from '#shared/repository/repo-types'
import { composeWorktreeId } from '#shared/worktree/id'
import type { WorktreeMeta } from '#shared/worktree/meta-types'
import type { GitWorktreeInfo } from '#shared/worktree/types'
import { isDescendantOrEqualExact } from '../../filesystem/local-file-io/filesystem-path-containment'
import { getManagedWorkspaceKeys } from '../../persistence/loading-store/worktree-metadata/worktree-meta-structure-index'

type HostCatalog = {
  hidden: Set<string>
  rootsByRepo: Map<string, Set<string>>
}
type Catalog = {
  hosts: Map<string, HostCatalog>
  locators: Map<string, string | null>
  localMounts: Map<string, string>
}

// The store replaces the key index on membership changes, even when the locator is unchanged.
const catalogs = new WeakMap<readonly string[], Catalog>()

function catalogOf(metadata: Record<string, WorktreeMeta>): Catalog {
  return catalogForKeys(getManagedWorkspaceKeys(metadata), (key) => metadata[key])
}

function catalogForKeys(
  keys: readonly string[],
  readMeta: (key: string) => WorktreeMeta | undefined
): Catalog {
  const cached = catalogs.get(keys)
  if (cached) {
    return cached
  }
  const catalog: Catalog = { hosts: new Map(), locators: new Map(), localMounts: new Map() }
  for (const key of keys) {
    const meta = readMeta(key)
    if (!meta?.workspaceId || !meta.hostId || !meta.taskFolderRoot) {
      continue
    }
    const { locators, hosts } = catalog
    locators.set(meta.workspaceId, locators.has(meta.workspaceId) ? null : key)
    let host = hosts.get(meta.hostId)
    if (!host) {
      host = { hidden: new Set(), rootsByRepo: new Map() }
      hosts.set(meta.hostId, host)
    }
    const suffix = composeWorktreeId('', meta.taskFolderRoot)
    if (key.endsWith(suffix)) {
      const repoId = key.slice(0, -suffix.length)
      const roots = host.rootsByRepo.get(repoId) ?? new Set<string>()
      roots.add(meta.taskFolderRoot)
      host.rootsByRepo.set(repoId, roots)
    }
    for (const member of meta.taskFolderMembers ?? []) {
      if (member.kind === 'git' && member.mode !== 'existing') {
        host.hidden.add(normalizeRuntimePathForComparison(member.checkoutPath))
      }
      if (
        meta.hostId === LOCAL_EXECUTION_HOST_ID &&
        member.kind === 'folder' &&
        member.mode === 'shared' &&
        member.sharedFolderRoot &&
        isAbsolute(member.sharedFolderRoot) &&
        isAbsolute(member.checkoutPath) &&
        !isAbsolute(member.relativePath) &&
        resolve(meta.taskFolderRoot, member.relativePath) === member.checkoutPath &&
        member.checkoutPath !== meta.taskFolderRoot &&
        isDescendantOrEqualExact(member.checkoutPath, meta.taskFolderRoot)
      ) {
        catalog.localMounts.set(member.checkoutPath, member.sharedFolderRoot)
      }
    }
  }
  catalogs.set(keys, catalog)
  return catalog
}

/** Keep an existing mount usable after the project stops offering it to new workspaces. */
export function sharedFolderRootForMount(
  metadata: Record<string, WorktreeMeta> | undefined,
  target: string
): string | undefined {
  if (!metadata) {
    return
  }
  const { localMounts } = catalogOf(metadata)
  if (!localMounts.size) {
    return
  }
  for (let dir = target; ;) {
    const root = localMounts.get(dir)
    const parent = dirname(dir)
    if (root || parent === dir) {
      return root
    }
    dir = parent
  }
}

// Git lists the member checkouts. Clients of the legacy catalog need one row for the workspace instead.
export function workspaceCatalogRows(
  store: {
    getAllWorktreeMeta: () => Record<string, WorktreeMeta>
    parts?: { metadata?: { getManagedWorkspaceKeys?: () => readonly string[] } }
    getWorktreeMeta: (key: string) => WorktreeMeta | undefined
  },
  repo: Repo,
  checkouts: GitWorktreeInfo[]
): GitWorktreeInfo[] {
  const catalog = store.parts?.metadata?.getManagedWorkspaceKeys
    ? catalogForKeys(store.parts.metadata.getManagedWorkspaceKeys(), (key) =>
        store.getWorktreeMeta(key)
      )
    : catalogOf(store.getAllWorktreeMeta())
  const host = catalog.hosts.get(getRepoExecutionHostId(repo))
  const roots = host?.rootsByRepo.get(repo.id)
  if (!host || (!host.hidden.size && !roots?.size)) {
    return checkouts
  }
  const rows = checkouts.filter(
    (row) =>
      row.isMainWorktree ||
      (!roots?.has(row.path) && !host.hidden.has(normalizeRuntimePathForComparison(row.path)))
  )
  for (const path of roots ?? []) {
    if (path !== repo.path) {
      rows.push({ path, branch: '', head: '', isBare: false, isMainWorktree: false })
    }
  }
  return rows
}

export function assertNoManagedWorkspaces(
  repo: RepoHostTarget,
  metadata: Record<string, WorktreeMeta>
): void {
  if (getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
    return
  }
  const owned = getManagedWorkspaceKeys(metadata).some(
    (key) => key.startsWith(`${repo.id}::`) && metadata[key]?.hostId === LOCAL_EXECUTION_HOST_ID
  )
  if (owned) {
    throw new Error('Remove the managed workspaces in this project before removing its host.')
  }
}

export function managedWorkspaceLocator(
  metadata: Record<string, WorktreeMeta> | undefined,
  id: string
): string | null {
  if (!metadata) {
    return null
  }
  return catalogOf(metadata).locators.get(id) ?? null
}
