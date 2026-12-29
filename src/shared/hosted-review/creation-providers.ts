export const HOSTED_REVIEW_CREATION_PROVIDERS = [
  'github',
  'gitlab',
  'bitbucket',
  'azure-devops',
  'gitea',
  'codecommit'
] as const

export type HostedReviewCreationProvider = (typeof HOSTED_REVIEW_CREATION_PROVIDERS)[number]
