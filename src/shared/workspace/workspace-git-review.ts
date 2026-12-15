import type { WorktreeMeta } from '../worktree/meta-types'
import type { HostedReviewLinkKey } from '../worktree/hosted-review/hosted-review-links'
import type { WorkspaceMember } from './workspace'

export type WorkspaceGitReview = Partial<
  Pick<WorktreeMeta, HostedReviewLinkKey | 'diffComments' | 'suppressedGitHubPR' | 'pushTarget'>
> & { baseRef?: string | null; reviewBranch?: string; revision: number }

export type WorkspaceGitReviews = Record<string, WorkspaceGitReview>

// Kept in workspace metadata, never in the checkout manifest or in the planned base/branch.
export function memberReviewKey(member: WorkspaceMember): string {
  return JSON.stringify([
    member.memberId,
    member.checkoutPath,
    member.gitMarkerInode ?? member.gitdirPath ?? member.sourcePath
  ])
}
