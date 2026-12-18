import { mkdir, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  isProjectDirectoryInput,
  isWorkspaceDirectoryName
} from '../../../../shared/workspace/naming/workspace-directory'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import { composeWorktreeId } from '../../../../shared/worktree/id'
import { foldLatinAccents } from '../../../../shared/text/latin-accent-folding'
import { clampUtf8TextPrefix } from '../../../../shared/text/utf8-byte-limits'
import {
  computeWorkspaceRoot,
  getWorktreePathSettings
} from '../../../ipc/worktrees/paths/worktree-logic'
import {
  finishWorktreeBranchSegment,
  finishWorktreeNameSegment,
  sanitizeWorktreeBranchSegments
} from '../../../ipc/worktrees/paths/worktree-name-sanitization'
import { getManagedWorkspaceKeys } from '../../../persistence/loading-store/worktree-metadata/worktree-meta-structure-index'
import { readWorktreeMetaForRepo } from '../../../persistence/host-qualified-worktree-meta'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { getDefaultCreateProjectParent } from '../../repositories/default-create-project-parent'

function clampSegment(segment: string): string {
  // Leave room for a collision suffix and Git's lock file.
  const prefix = clampUtf8TextPrefix(segment, 240)
  return /^\p{M}/u.test(segment.slice(prefix.length)) ? prefix.replace(/\P{M}\p{M}*$/u, '') : prefix
}

export function defaultWorkspaceNames(name: string, fallback: string) {
  const branch =
    sanitizeWorktreeBranchSegments(foldLatinAccents(name), process.platform)
      .split('/')
      .map((segment) => finishWorktreeBranchSegment(clampSegment(segment), process.platform))
      .filter(Boolean)
      .join('/') || fallback
  const directory =
    finishWorktreeNameSegment(
      clampSegment(branch.replaceAll('/', '-').toLowerCase()),
      process.platform
    ) || fallback
  return { branch: branch === 'HEAD' ? 'head' : branch, directory }
}

export function managedWorkspaceRoot(
  repo: Repo,
  settings: Parameters<typeof getWorktreePathSettings>[1]
): string {
  return computeWorkspaceRoot(repo.path, getWorktreePathSettings(repo, settings))
}

export function directoryReservations(store: RuntimeStore, repo?: Repo) {
  const metadata = store.getAllWorktreeMeta()
  const reserved = new Set<string>()
  for (const key of getManagedWorkspaceKeys(metadata)) {
    const meta = metadata[key]
    if (meta?.taskFolderRoot && meta.hostId === LOCAL_EXECUTION_HOST_ID) {
      reserved.add(normalizeRuntimePathForComparison(meta.taskFolderRoot))
    }
  }
  for (const entry of store.getRepos()) {
    if (getRepoExecutionHostId(entry) === LOCAL_EXECUTION_HOST_ID) {
      reserved.add(normalizeRuntimePathForComparison(entry.path))
      if (entry.workspaceProjectId && entry.worktreeBasePath) {
        reserved.add(normalizeRuntimePathForComparison(entry.worktreeBasePath))
      }
    }
  }
  return (root: string) =>
    reserved.has(normalizeRuntimePathForComparison(root)) ||
    (!!repo && !!readWorktreeMetaForRepo(store, composeWorktreeId(repo.id, root), repo))
}

type DirectoryRequest = {
  parent: string
  preferred: string
  exact?: string
  isReserved?: (candidate: string) => boolean
  preview?: boolean
}

export async function resolveManagedDirectory(args: DirectoryRequest) {
  const { parent, preferred, exact, isReserved, preview } = args
  if (exact !== undefined && !isWorkspaceDirectoryName(exact)) {
    throw new Error('Choose a single valid directory name without path separators.')
  }
  if (!preview) {
    await mkdir(parent, { recursive: true })
  }
  for (let index = 1; index < 10_000; index++) {
    const suffix = index === 1 ? '' : `-${index}`
    const directory = exact ?? preferred + suffix
    const root = path.join(parent, directory)
    let taken = !!isReserved?.(root)
    if (!taken) {
      try {
        if (preview) {
          taken = !!(await lstat(root))
        } else {
          // Exclusive mkdir is the final authority even after a successful preview.
          await mkdir(root)
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== (preview ? 'ENOENT' : 'EEXIST')) {
          throw error
        }
        taken = !preview
      }
    }
    if (!taken || (preview && exact !== undefined)) {
      return { root, directory, suffix, taken }
    }
    if (exact !== undefined) {
      throw new Error(`Directory already exists or is reserved: ${root}`)
    }
  }
  throw new Error('Unable to reserve a unique directory')
}

export function resolveProjectDirectory(
  store: RuntimeStore,
  name: string,
  directory: string | undefined,
  preview = false
) {
  const customPath = directory?.startsWith('~/')
    ? path.join(homedir(), directory.slice(2))
    : directory
  const absolute = customPath && path.isAbsolute(customPath)
  const parent = absolute
    ? path.dirname(customPath)
    : getDefaultCreateProjectParent(store.getSettings())
  const exact = absolute ? path.basename(customPath) : customPath
  if (directory !== undefined && !isProjectDirectoryInput(directory)) {
    throw new Error('Enter a folder name or an absolute path to a new project directory.')
  }
  return resolveManagedDirectory({
    parent,
    preferred: defaultWorkspaceNames(name, 'project').directory,
    exact,
    isReserved: directoryReservations(store),
    preview
  })
}
