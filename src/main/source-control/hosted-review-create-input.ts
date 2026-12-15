import type { CreateHostedReviewInput } from '../../shared/source-control/hosted-review/hosted-review-contracts'

// Dispatch only the review fields. The host owns repository selection and execution options.
export function hostedReviewCreateInput(args: CreateHostedReviewInput): CreateHostedReviewInput {
  return {
    provider: args.provider,
    base: args.base,
    head: args.head,
    title: args.title,
    body: args.body,
    draft: args.draft,
    ...(args.expectedCodeCommitTarget !== undefined && {
      expectedCodeCommitTarget: args.expectedCodeCommitTarget
    }),
    ...(args.useTemplate !== undefined ? { useTemplate: args.useTemplate } : {})
  }
}
