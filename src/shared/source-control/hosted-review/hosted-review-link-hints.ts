import type { WorktreeMeta } from '../../worktree/meta-types'
import type { HostedReviewLinkKey } from '../../worktree/hosted-review/hosted-review-links'

export type LinkedReviewHints = {
  linkedGitHubPR?: number | null
  fallbackGitHubPR?: number | null
  linkedGitLabMR?: number | null
  linkedBitbucketPR?: number | null
  linkedAzureDevOpsPR?: number | null
  linkedGiteaPR?: number | null
  linkedCodeCommitPR?: number | null
}

export function getLinkedReviewHints(
  worktree: Partial<Pick<WorktreeMeta, HostedReviewLinkKey>>
): LinkedReviewHints {
  return {
    linkedGitHubPR: worktree.linkedPR ?? null,
    linkedGitLabMR: worktree.linkedGitLabMR ?? null,
    linkedBitbucketPR: worktree.linkedBitbucketPR ?? null,
    linkedAzureDevOpsPR: worktree.linkedAzureDevOpsPR ?? null,
    linkedGiteaPR: worktree.linkedGiteaPR ?? null,
    linkedCodeCommitPR: worktree.linkedCodeCommitPR ?? null
  }
}
