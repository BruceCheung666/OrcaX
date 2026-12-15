import type { WorktreeMeta } from '../../../../../../shared/worktree/meta-types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  parseWorkspaceGitMemberId,
  findWorkspaceGitMember
} from '../../../../../../shared/workspace/workspace-git-member'
import {
  memberReviewKey,
  type WorkspaceGitReview
} from '../../../../../../shared/workspace/workspace-git-review'
import {
  canonicalHostedReviewBranchIdentity,
  HOSTED_REVIEW_LINK_KEYS
} from '../../../../../../shared/worktree/hosted-review/hosted-review-links'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { findIndexedWorktreeOwnerForHost } from '@/lib/workspace/ownership/worktree-runtime-owner-index'
import { updateGitMemberReview } from '@/runtime/source-control/git/runtime-member-review'
import { runtimeTargetForWorktreeOwner } from '../listing/worktree-owner-target'
import { encodePushTargetClearForRuntimeRpc } from './hosted-review-link-update-encoding'
import { buildWorktreeMetaStateUpdate } from './worktree-meta-state-update'
import { workspaceGitMemberRow } from '@/lib/workspace/ownership/workspace-git-member-row'
import { setBoundedWorktreeRecordEntry } from '../../editor/bounded-worktree-record'
import type { WorktreeSliceSet, WorktreeSliceGet } from '../listing/worktree-slice-types'
import type { WorktreeSlice } from '../worktree-slice-contract'

export function updateMemberGitIdentity(
  state: ReturnType<WorktreeSliceGet>,
  set: WorktreeSliceSet,
  ...[worktreeId, identity, ownerHostId]: Parameters<WorktreeSlice['updateWorktreeGitIdentity']>
) {
  const member = workspaceGitMemberRow(state, worktreeId, ownerHostId ?? undefined)
  if (!member) {
    return
  }
  const head = identity.head ?? member.head
  const branch = identity.branch === null ? '' : (identity.branch ?? member.branch)
  if (state.gitMemberViews?.[worktreeId] && member.head === head && member.branch === branch) {
    return
  }
  set({
    gitMemberViews: setBoundedWorktreeRecordEntry(
      state.gitMemberViews ?? {},
      worktreeId,
      { head, branch },
      128
    )
  })
}

export function updateMemberReviewState(
  state: ReturnType<WorktreeSliceGet>,
  id: string,
  update: (review: WorkspaceGitReview) => WorkspaceGitReview
) {
  const ref = parseWorkspaceGitMemberId(id)
  if (!ref) {
    return state
  }
  const parent = findIndexedWorktreeOwnerForHost(
    selectWorktreesByRepo(state),
    ref.parentId,
    ref.hostId
  )
  const member = parent && findWorkspaceGitMember(parent, id)
  if (!parent || !member) {
    return state
  }
  const key = memberReviewKey(member)
  const current = parent.workspaceGitReviews?.[key] ?? { revision: 0 }
  const next = update(current)
  if (current === next) {
    return state
  }
  return buildWorktreeMetaStateUpdate(state, {
    worktreeId: ref.parentId,
    executionHostId: ref.hostId,
    updates: { workspaceGitReviews: { ...parent.workspaceGitReviews, [key]: next } }
  })
}

export async function persistMemberReview(
  get: WorktreeSliceGet,
  set: WorktreeSliceSet,
  worktreeId: string,
  hostId: ExecutionHostId | undefined,
  changes: Partial<WorktreeMeta>
) {
  const row = workspaceGitMemberRow(get(), worktreeId, hostId)
  if (!row) {
    throw new Error('This Git checkout is no longer attached to the workspace.')
  }
  const fields = ['baseRef', 'pushTarget', 'suppressedGitHubPR', ...HOSTED_REVIEW_LINK_KEYS]
  const patch = Object.fromEntries(
    Object.entries(encodePushTargetClearForRuntimeRpc(changes)).filter(([field]) =>
      fields.includes(field)
    )
  )
  if (Object.hasOwn(changes, 'baseRef') && changes.baseRef === undefined) {
    patch.baseRef = null
  }
  if (!Object.keys(patch).length) {
    throw new Error('This operation requires the owning workspace.')
  }
  const { review } = await updateGitMemberReview(
    runtimeTargetForWorktreeOwner(get(), worktreeId, hostId),
    worktreeId,
    canonicalHostedReviewBranchIdentity(row.branch),
    patch
  )
  set((state) =>
    updateMemberReviewState(state, worktreeId, (current) =>
      current.revision >= review.revision
        ? current
        : { ...review, diffComments: current.diffComments }
    )
  )
}
