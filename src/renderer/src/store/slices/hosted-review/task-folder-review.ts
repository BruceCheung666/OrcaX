import type {
  HostedReviewForBranchArgs,
  HostedReviewForBranchOutcome
} from '../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { LinkedReviewHints } from './hosted-review-cache-identity'
import {
  hostedReviewBranchLookupArgs,
  requestHostedReviewForBranch,
  type HostedReviewFetchOptions
} from './hosted-review-cache-state'

// Path-only members use the workspace host's review cache, never a same-path registration.
export function requestTaskFolderReview(
  route: NonNullable<HostedReviewFetchOptions['taskFolderRoute']>,
  repoPath: string,
  branch: string,
  options?: HostedReviewFetchOptions &
    LinkedReviewHints &
    Pick<HostedReviewForBranchArgs, 'taskFolderMemberId' | 'includeTaskFolderChecks'>
): Promise<HostedReviewForBranchOutcome> {
  const args = {
    ...hostedReviewBranchLookupArgs(branch, options),
    taskFolderWorktreeId: route.worktreeId,
    taskFolderMemberId: options?.taskFolderMemberId,
    includeTaskFolderChecks: options?.includeTaskFolderChecks
  }
  return requestHostedReviewForBranch(
    route.target,
    route.target.kind === 'environment' ? { repo: repoPath, ...args } : null,
    { repoPath, ...args }
  )
}
