import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { applyDiffCommentWrite } from '../../../../shared/file-review/diff-comment-mutation'
import { getGitCurrentBranchNameStrict } from '../../../../shared/git/refs/git-current-branch'
import type { GitSetMemberReviewRequest } from '../../../../shared/rpc-contract/source-control/git-task-folder-params'
import {
  findWorkspaceGitMember,
  parseWorkspaceGitMemberId
} from '../../../../shared/workspace/workspace-git-member'
import {
  memberReviewKey,
  type WorkspaceGitReview
} from '../../../../shared/workspace/workspace-git-review'
import { hostWorktreeTarget } from '../../../../shared/worktree/host-qualified-identity'
import { HOSTED_REVIEW_LINK_KEYS } from '../../../../shared/worktree/hosted-review/hosted-review-links'
import type { GitPushTarget } from '../../../../shared/worktree/types'
import { readWorktreeMetaForHost } from '../../../persistence/host-qualified-worktree-meta'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { ResolvedWorktree } from '../catalog/runtime-worktree-path-identity'
import { runTaskFolderGit } from '../task-folder/task-folder-git'
import { resolveWorkspaceMemberGitTarget } from './workspace-member-git-target'

function patchReview(
  store: RuntimeStore,
  id: string,
  update: (previous: WorkspaceGitReview) => WorkspaceGitReview | undefined
) {
  const ref = parseWorkspaceGitMemberId(id)
  if (!ref) {
    return
  }
  const meta = readWorktreeMetaForHost(store, ref.parentId, LOCAL_EXECUTION_HOST_ID)
  const member =
    meta && findWorkspaceGitMember({ ...meta, id: ref.parentId, hostId: ref.hostId }, id)
  if (!member || !meta || meta.isArchived) {
    return
  }
  const key = memberReviewKey(member)
  const current = meta.workspaceGitReviews?.[key] ?? { revision: 0 }
  const next = update(current)
  if (!next) {
    return
  }
  const review = { ...next, revision: current.revision + 1 }
  store.setWorktreeMeta(hostWorktreeTarget({ id: ref.parentId, hostId: LOCAL_EXECUTION_HOST_ID }), {
    workspaceGitReviews: { ...meta.workspaceGitReviews, [key]: review }
  })
  return { key, review, parentId: ref.parentId }
}

export function recordMemberPushRemote(store: RuntimeStore, id: string, pushTarget: GitPushTarget) {
  patchReview(store, id, (current) => {
    const target = current.pushTarget
    return target &&
      target.remoteName === pushTarget.remoteName &&
      target.branchName === pushTarget.branchName &&
      target.remoteUrl === pushTarget.remoteUrl
      ? { ...current, pushTarget }
      : undefined
  })
}

export async function setWorkspaceMemberReview(
  store: RuntimeStore,
  { worktree, expectedBranch, updates }: GitSetMemberReviewRequest,
  resolveParent: (parentId: string) => Promise<ResolvedWorktree>
) {
  const id = worktree.startsWith('id:') ? worktree.slice(3) : ''
  const target = await resolveWorkspaceMemberGitTarget(store, id, resolveParent)
  const {
    diffComments,
    diffCommentsBase,
    deliveredDiffCommentSnapshots,
    baseRef,
    pushTarget,
    ...links
  } = updates
  const changingLink =
    pushTarget !== undefined ||
    updates.suppressedGitHubPR !== undefined ||
    HOSTED_REVIEW_LINK_KEYS.some((key) => updates[key] !== undefined)
  if (changingLink) {
    const branch = await getGitCurrentBranchNameStrict(async (args) => ({
      stdout: await runTaskFolderGit(target.worktree.path, args)
    }))
    if (!branch || branch !== expectedBranch) {
      throw new Error('The branch changed. Review this repository before linking a pull request.')
    }
  }
  const result = patchReview(store, id, (previous) => {
    const current =
      changingLink && previous.reviewBranch !== expectedBranch
        ? {
            revision: previous.revision,
            baseRef: previous.baseRef,
            diffComments: previous.diffComments
          }
        : previous
    return {
      ...current,
      ...(baseRef !== undefined ? { baseRef } : {}),
      ...(changingLink ? { ...links, reviewBranch: expectedBranch } : {}),
      ...(pushTarget !== undefined ? { pushTarget: pushTarget ?? undefined } : {}),
      ...(diffComments || deliveredDiffCommentSnapshots
        ? {
            diffComments: applyDiffCommentWrite(previous.diffComments, {
              diffComments,
              diffCommentsBase,
              deliveredDiffCommentSnapshots
            })
          }
        : {})
    }
  })
  if (!result) {
    throw new Error('This Git checkout is no longer attached to the workspace.')
  }
  return result
}
