import type { HostedReviewProvider } from './hosted-review-contracts'

import {
  HOSTED_REVIEW_CREATION_PROVIDERS,
  type HostedReviewCreationProvider
} from '../../hosted-review/creation-providers'
export {
  HOSTED_REVIEW_CREATION_PROVIDERS,
  type HostedReviewCreationProvider
} from '../../hosted-review/creation-providers'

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
