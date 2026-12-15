import type { WorktreeMeta } from '../meta-types'
import type { HostedReviewCreationProvider } from '../../source-control/hosted-review/hosted-review-creation-providers'

export const HOSTED_REVIEW_LINK_FIELDS = {
  github: 'linkedPR',
  gitlab: 'linkedGitLabMR',
  bitbucket: 'linkedBitbucketPR',
  'azure-devops': 'linkedAzureDevOpsPR',
  gitea: 'linkedGiteaPR',
  codecommit: 'linkedCodeCommitPR'
} as const satisfies Record<HostedReviewCreationProvider, keyof WorktreeMeta>

export type HostedReviewLinkKey = (typeof HOSTED_REVIEW_LINK_FIELDS)[HostedReviewCreationProvider]

export const HOSTED_REVIEW_LINK_KEYS: readonly HostedReviewLinkKey[] =
  Object.values(HOSTED_REVIEW_LINK_FIELDS)

export const CLEARED_HOSTED_REVIEW_SELECTION_UPDATES: Pick<WorktreeMeta, HostedReviewLinkKey> = {
  linkedPR: null,
  linkedGitLabMR: null,
  linkedBitbucketPR: null,
  linkedAzureDevOpsPR: null,
  linkedGiteaPR: null,
  linkedCodeCommitPR: null
}

/** Branch switches clear the active review and push target, preserving workspace references. */
export const CLEARED_HOSTED_REVIEW_LINK_UPDATES: Pick<
  WorktreeMeta,
  HostedReviewLinkKey | 'pushTarget'
> = {
  ...CLEARED_HOSTED_REVIEW_SELECTION_UPDATES,
  pushTarget: undefined
}

export function canonicalHostedReviewBranchIdentity(branch: string): string {
  return branch.replace(/^refs\/heads\//, '').trim()
}
