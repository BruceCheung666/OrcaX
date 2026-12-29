import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import type {
  HostedReviewProvider,
  HostedReviewCreationEligibilityArgs,
  HostedReviewLookupOutcome,
  HostedReviewInfo,
  CodeCommitReviewTarget
} from '#shared/source-control/hosted-review/hosted-review-contracts'
import type { ResolvedCodeCommitTarget } from './codecommit/codecommit-cli'
import { resolveCodeCommitTarget } from './codecommit/repository-ref'
import { getHostedReviewForBranch } from './hosted-review'
import { hostedReviewExecutionContext } from './hosted-review-creation-git-state'
import type { HostedReviewExecutionOptions } from './hosted-review-git-options'

// Ignore legacy wire connectionId; only the resolved execution host authorizes routing.
export type HostedReviewCreationEligibilityInput = Omit<
  HostedReviewCreationEligibilityArgs,
  'connectionId'
> & {
  executionHostId: ExecutionHostId
  // Create enforces submitted base; renderer preview may correct a local-only parent.
  enforceBaseOnRemote?: boolean
  savedBases?: readonly (string | undefined)[]
  expectedCodeCommitTarget?: string
} & HostedReviewExecutionOptions

export async function lookupReviewForCreation(
  provider: HostedReviewProvider,
  args: HostedReviewCreationEligibilityInput,
  branch: string,
  baseBranch: string | null
): Promise<{
  review: HostedReviewInfo | null
  reviewLookupOutcome: HostedReviewLookupOutcome
  lookupError?: unknown
  codeCommitTarget?: CodeCommitReviewTarget
}> {
  let preparedCodeCommit: ResolvedCodeCommitTarget | undefined
  try {
    if (provider === 'codecommit') {
      const { CodeCommitError, resolveCodeCommitCliTarget } =
        await import('./codecommit/codecommit-cli')
      const repository = await resolveCodeCommitTarget(args)
      if (!repository) {
        throw new CodeCommitError('unavailable')
      }
      preparedCodeCommit = await resolveCodeCommitCliTarget(repository)
      if (
        args.expectedCodeCommitTarget &&
        preparedCodeCommit.preview.key !== args.expectedCodeCommitTarget
      ) {
        return {
          review: null,
          reviewLookupOutcome: 'unavailable',
          codeCommitTarget: preparedCodeCommit.preview
        }
      }
      if (!preparedCodeCommit.region) {
        throw new CodeCommitError('auth')
      }
    }
    const review = await getHostedReviewForBranch({
      ...(preparedCodeCommit && { preparedCodeCommit }),
      repoPath: args.repoPath,
      branch,
      ...((provider === 'gitea' || provider === 'codecommit') && baseBranch
        ? { creationBaseBranch: baseBranch }
        : {}),
      ...(provider === 'codecommit' && args.enforceBaseOnRemote ? { force: true } : {}),
      linkedGitHubPR: args.linkedGitHubPR ?? null,
      fallbackGitHubPR: args.linkedGitHubPR == null ? (args.fallbackGitHubPR ?? null) : null,
      linkedGitLabMR: args.linkedGitLabMR ?? null,
      linkedBitbucketPR: args.linkedBitbucketPR ?? null,
      linkedAzureDevOpsPR: args.linkedAzureDevOpsPR ?? null,
      linkedGiteaPR: args.linkedGiteaPR ?? null,
      linkedCodeCommitPR: args.linkedCodeCommitPR ?? null,
      currentHeadOid: args.currentHeadOid ?? null,
      executionHostId: args.executionHostId,
      // The acted-on worktree earns active pacing so external review creation promptly blocks duplicates (#11532).
      active: true,
      requireFreshAbsence: true,
      ...hostedReviewExecutionContext(args)
    })
    return {
      review,
      reviewLookupOutcome: review ? 'found' : 'not_found',
      codeCommitTarget: preparedCodeCommit?.preview
    }
  } catch (lookupError) {
    // An unavailable lookup cannot prove that a branch is free.
    console.warn(
      'Hosted review lookup failed; treating existing-review as unavailable:',
      lookupError
    )
    return {
      review: null,
      reviewLookupOutcome: 'unavailable',
      lookupError,
      codeCommitTarget: preparedCodeCommit?.preview
    }
  }
}
