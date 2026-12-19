import {
  HOSTED_REVIEW_LINK_FIELDS,
  HOSTED_REVIEW_LINK_KEYS
} from '../../../../../../shared/worktree/hosted-review/hosted-review-links'
import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { isGitHubPRSuppressed } from '../../../../../../shared/worktree/hosted-review/github-pr-suppression'
import {
  getWorktreeCardPrDisplay,
  isCachedMergedBranchPRCurrentForWorktree
} from '@/components/sidebar/workspace-card/review/worktree-card-pr-display'
import type { ParentPrChecksCacheEntry } from './parent-pr-checks-row-types'
import type { Translate } from '@/i18n/use-translate'

export function canUseParentPrChecksHostedReviewCacheEntry(
  worktree: Worktree,
  review: HostedReviewInfo,
  entry: ParentPrChecksCacheEntry<HostedReviewInfo>,
  t?: Translate
): boolean {
  if (review.provider === 'github' && isGitHubPRSuppressed(worktree, review.number)) {
    return false
  }
  // Why: only GitHub proves merged-head containment; other providers follow the child card's rule.
  if (
    review.provider === 'github' &&
    review.state === 'merged' &&
    !isCachedMergedBranchPRCurrentForWorktree(review, worktree)
  ) {
    return false
  }
  if (HOSTED_REVIEW_LINK_KEYS.some((field) => worktree[field] != null)) {
    return (
      review.provider !== 'unsupported' &&
      worktree[HOSTED_REVIEW_LINK_FIELDS[review.provider]] === review.number
    )
  }
  if ((entry.linkedReviewHintKey ?? '') !== '') {
    return false
  }
  const display = getWorktreeCardPrDisplay(
    review,
    worktree,
    {
      reviewHintKey: entry.linkedReviewHintKey,
      suppressedGitHubPR: worktree.suppressedGitHubPR ?? null
    },
    t
  )
  return display?.provider === review.provider && display.number === review.number
}
