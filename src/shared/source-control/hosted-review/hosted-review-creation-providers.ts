import type { HostedReviewProvider } from './hosted-review-contracts'

export const HOSTED_REVIEW_CREATION_PROVIDERS = [
  'github',
  'gitlab',
  'bitbucket',
  'azure-devops',
  'gitea',
  'codecommit'
] as const

export type HostedReviewCreationProvider = (typeof HOSTED_REVIEW_CREATION_PROVIDERS)[number]

// Accept arbitrary wire strings so newer hosts’ unknown provider tokens fail the creation gate safely.
export function supportsHostedReviewCreation(
  provider: string | null | undefined
): provider is HostedReviewCreationProvider {
  return HOSTED_REVIEW_CREATION_PROVIDERS.some((value) => value === provider)
}

export function resolveHostedReviewCreationProvider(
  provider: HostedReviewProvider | null | undefined
): HostedReviewCreationProvider {
  return supportsHostedReviewCreation(provider) ? provider : 'github'
}
