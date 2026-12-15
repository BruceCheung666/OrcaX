import type { HostedReviewProvider } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import {
  HOSTED_REVIEW_LINK_FIELDS,
  type HostedReviewLinkKey
} from '../../../../../../shared/worktree/hosted-review/hosted-review-links'

export type CreatedHostedReviewLink = {
  worktree: Partial<Record<HostedReviewLinkKey, number>>
  lookup: Partial<Record<Exclude<HostedReviewLinkKey, 'linkedPR'> | 'linkedGitHubPR', number>>
}

export function resolveCreatedHostedReviewLink(
  provider: HostedReviewProvider,
  number: number
): CreatedHostedReviewLink {
  if (provider === 'unsupported') {
    return { worktree: {}, lookup: {} }
  }
  const field = HOSTED_REVIEW_LINK_FIELDS[provider]
  return {
    worktree: { [field]: number },
    lookup: { [field === 'linkedPR' ? 'linkedGitHubPR' : field]: number }
  }
}
