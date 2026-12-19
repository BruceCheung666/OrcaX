import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import {
  findWorkspaceGitMember,
  parseWorkspaceGitMemberId,
  projectWorkspaceGitMember
} from '../../../../shared/workspace/workspace-git-member'
import { readWorktreeMetaForHost } from '../../../persistence/host-qualified-worktree-meta'
import { getLocalProjectWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'
import { assertWslUncPathRunning } from '../../../wsl/filesystem/wsl-unc-access-gate'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { runtimePathsEqual, type ResolvedWorktree } from '../catalog/runtime-worktree-path-identity'
import { assertMemberIdentity } from '../task-folder/reviewed-member-action'

export async function resolveWorkspaceMemberGitTarget(
  store: RuntimeStore,
  id: string,
  resolveLocalParent: (parentId: string) => Promise<ResolvedWorktree>
) {
  const ref = parseWorkspaceGitMemberId(id)
  const unavailable = new Error('This Git checkout is no longer attached to the workspace.')
  if (!ref) {
    throw unavailable
  }
  const parent = await resolveLocalParent(ref.parentId)
  if (
    parent.id !== ref.parentId ||
    parent.removing ||
    (parent.hostId && parent.hostId !== LOCAL_EXECUTION_HOST_ID)
  ) {
    throw unavailable
  }

  // The client names this host by its own runtime alias. Only the host's live metadata grants access.
  const currentMember = () => {
    const meta = readWorktreeMetaForHost(store, parent.id, LOCAL_EXECUTION_HOST_ID)
    return meta && findWorkspaceGitMember({ ...meta, id: parent.id, hostId: ref.hostId }, id)
  }
  const member = currentMember()
  if (!member) {
    throw unavailable
  }
  const repo = member.repoId
    ? store.getRepoForHost?.(member.repoId, LOCAL_EXECUTION_HOST_ID)
    : undefined
  if (
    repo &&
    (getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID ||
      repo.kind === 'folder' ||
      !runtimePathsEqual(repo.path, member.sourcePath))
  ) {
    throw unavailable
  }
  const localGitOptions = repo ? getLocalProjectWorktreeGitOptions(store, repo) : {}
  await assertWslUncPathRunning(member.checkoutPath, localGitOptions.wslDistro)
  await assertMemberIdentity(member)
  const current = currentMember()
  if (!current || current.repoId !== member.repoId || current.sourcePath !== member.sourcePath) {
    throw unavailable
  }
  const row = projectWorkspaceGitMember(parent, member)
  const worktree: ResolvedWorktree = {
    ...row,
    git: {
      path: row.path,
      branch: row.branch,
      head: row.head,
      isMainWorktree: row.isMainWorktree,
      isBare: false
    },
    parentWorktreeId: parent.id,
    childWorktreeIds: [],
    lineage: null
  }
  return {
    worktree,
    parentRepoId: parent.repoId,
    member,
    repo,
    executionHostId: LOCAL_EXECUTION_HOST_ID,
    localGitOptions
  } as const
}

export async function resolveWorkspaceMemberReviewTarget(
  store: RuntimeStore,
  { repoSelector, worktreeSelector }: { repoSelector: string; worktreeSelector?: string },
  resolveLocalParent: (parentId: string) => Promise<ResolvedWorktree>
) {
  if (worktreeSelector !== undefined) {
    throw new Error('Access denied: conflicting workspace checkout')
  }
  const { worktree, member, parentRepoId } = await resolveWorkspaceMemberGitTarget(
    store,
    repoSelector,
    resolveLocalParent
  )
  const owner = store.getRepoForHost?.(parentRepoId, LOCAL_EXECUTION_HOST_ID)
  if (!owner || member.repoId || getRepoExecutionHostId(owner) !== LOCAL_EXECUTION_HOST_ID) {
    throw new Error('Access denied: workspace repository owner changed')
  }
  // Only the project runtime belongs to the parent. A disk member uses its own remote's account.
  return {
    repo: { ...owner, path: worktree.path, ghAccount: undefined, codeCommit: undefined },
    repoPath: worktree.path
  }
}
