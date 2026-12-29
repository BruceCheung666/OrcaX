import { refuseWslHostWindowsDrivePath } from '../../terminal/launch/wsl-host-windows-drive-guard'
import { parseWslUncPath } from '#shared/file-access/wsl-paths'
import { validWorkspaceBranch } from '#shared/workspace/naming/workspace-directory'
import { isFullGitObjectId } from '../../../git/refs/resolution/commit-object-ref'
import type { LocalGitExecOptions } from '../../../git/refs/resolution/repo-default-base-ref'
import { addMemberWorktreeOrUndo } from './task-folder-member-worktree-add'
import {
  addWorktree,
  persistWorktreeCreationBase,
  trackSameNameRemoteBase
} from '../../../git/worktrees/creation/worktree-add'
import { addSparseWorktree } from '../../../git/worktrees/creation/worktree-sparse-add'
import { resolveRemoteTrackingBase } from '../../repositories/remote-tracking-base-resolution'
import { canCheckoutExistingLocalBranch } from '../../../workspaces/creation/worktree-create-branch'
import {
  assertSafeGitArg,
  type MemberBase,
  refreshedMemberUpstream,
  resolveMemberTrackingRef,
  resolveTaskFolderMemberBaseRef,
  rollbackTaskFolderItems,
  runTaskFolderGit,
  taskFolderBranchExists,
  type TaskFolderRollbackItem
} from './task-folder-git'

async function resolveExistingMemberBranch(
  args: MemberBase,
  requested: string,
  options: LocalGitExecOptions
): Promise<{ branch: string; start?: string }> {
  const { repoPath, memberDisplayName } = args
  if (await canCheckoutExistingLocalBranch(repoPath, requested, requested, options, true)) {
    return { branch: requested }
  }

  const remote = assertSafeGitArg(args.memberDefaultRemote?.trim() || 'origin', 'remote')
  let tracking = await resolveRemoteTrackingBase(repoPath, requested, options)
  if (!tracking && !requested.startsWith('refs/')) {
    tracking = await resolveRemoteTrackingBase(
      repoPath,
      `refs/remotes/${remote}/${requested}`,
      options
    )
  }
  if (!tracking || !validWorkspaceBranch(tracking.branch) || isFullGitObjectId(tracking.branch)) {
    throw new Error(`Branch "${requested}" was not found in "${memberDisplayName}".`)
  }
  const { branch } = tracking
  if (branch !== requested && (await taskFolderBranchExists(repoPath, branch))) {
    throw new Error(
      `Local branch "${branch}" already exists in "${memberDisplayName}". Select "${branch}" to use it.`
    )
  }
  const start = await resolveMemberTrackingRef(args, tracking, options, 'fetch')
  if (!start) {
    throw new Error(
      `Branch "${branch}" was not found locally or on "${tracking.remote}" in "${memberDisplayName}".`
    )
  }
  return { branch, start }
}

export async function addTaskFolderGitMember(
  args: MemberBase & {
    branchName: string
    checkoutPath: string
    checkoutExistingBranch?: boolean
    sparseDirectories?: string[]
  }
): Promise<{ branch: string; baseRef?: string; rollback: TaskFolderRollbackItem }> {
  const requested = assertSafeGitArg(args.branchName, 'branch')
  const { repoPath, checkoutPath, checkoutExistingBranch, sparseDirectories } = args
  const wslDistro = parseWslUncPath(repoPath)?.distro
  const options = wslDistro ? { wslDistro } : {}
  const existing = checkoutExistingBranch
    ? await resolveExistingMemberBranch(args, requested, options)
    : undefined
  const branch = existing?.branch ?? requested
  let base: string | undefined
  if (!existing) {
    if (await taskFolderBranchExists(repoPath, branch)) {
      throw new Error(
        `Branch "${branch}" already exists in "${args.memberDisplayName}". Select Existing branch to use it or choose a new name.`
      )
    }
    base = await resolveTaskFolderMemberBaseRef(args)
  }
  const reuseLocal = existing && !existing.start
  const upstream =
    !existing && !base && args.refreshRemoteBase ? await refreshedMemberUpstream(args) : undefined
  const start = existing ? (existing.start ?? branch) : (base ?? upstream)
  const rollback: TaskFolderRollbackItem = {
    kind: 'git',
    sourcePath: repoPath,
    checkoutPath,
    ...(!reuseLocal ? { createdBranch: branch } : {})
  }
  const managedAdd = !!existing || !!sparseDirectories?.length
  if (managedAdd) {
    await refuseWslHostWindowsDrivePath(repoPath)
    const addOptions = {
      ...options,
      pathProvenAbsent: true,
      checkoutExistingBranch: !!reuseLocal,
      trackRemoteBranch: !!existing?.start
    }
    const startPoint = reuseLocal ? undefined : start
    const result = sparseDirectories?.length
      ? await addSparseWorktree(
          repoPath,
          checkoutPath,
          branch,
          sparseDirectories,
          startPoint,
          false,
          addOptions
        )
      : await addWorktree(repoPath, checkoutPath, branch, startPoint, false, false, addOptions)
    if (result.upstreamWarning) {
      args.onWarning?.(result.upstreamWarning)
    }
  } else {
    await addMemberWorktreeOrUndo({ repoPath, checkoutPath, branch, startPoint: start })
  }
  try {
    if (!managedAdd && upstream) {
      await persistWorktreeCreationBase(checkoutPath, branch, upstream, options)
    }
    if (checkoutExistingBranch) {
      const head = await runTaskFolderGit(checkoutPath, ['symbolic-ref', 'HEAD'])
      if (head !== `refs/heads/${branch}`) {
        throw new Error(`Could not check out the exact local branch "${branch}".`)
      }
    }
    if (!managedAdd && base?.startsWith('refs/remotes/')) {
      const remoteTrackingBase = await resolveRemoteTrackingBase(repoPath, base, options)
      await trackSameNameRemoteBase(
        checkoutPath,
        branch,
        base.slice('refs/remotes/'.length),
        base,
        {
          ...options,
          remoteTrackingBase: remoteTrackingBase ?? undefined
        }
      )
    }
    return { branch, baseRef: base === 'HEAD' || base === '@' ? undefined : base, rollback }
  } catch (error) {
    await rollbackTaskFolderItems([rollback])
    throw error
  }
}
