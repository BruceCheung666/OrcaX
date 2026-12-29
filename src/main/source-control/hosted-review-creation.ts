import { CODECOMMIT_TARGET_CHANGED } from './codecommit/repository-ref'
import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import type {
  CreateHostedReviewInput,
  CreateHostedReviewResult,
  HostedReviewCreationEligibility
} from '../../shared/source-control/hosted-review/hosted-review-contracts'
import { supportsHostedReviewCreation } from '../../shared/source-control/hosted-review/hosted-review-creation-providers'
import { normalizeHostedReviewBaseRef } from '../../shared/source-control/hosted-review/hosted-review-refs'
import { getOriginGitHubApiRepository } from '../github/repositories/github-api-repository-remote-probe'
import { isDefaultGitHubHost } from '../../shared/github/repositories/repository-identity-key'
import {
  detectHostedReviewProvider,
  getForgeProviderForRepository
} from './forge-provider-detection'
import { invalidateHostedReviewBranchCache } from './hosted-review-branch-cache'
import {
  lookupReviewForCreation,
  type HostedReviewCreationEligibilityInput
} from './hosted-review-creation-lookup'
import {
  blockedEligibilityToCreateResult,
  UNSUPPORTED_HOSTED_REVIEW_PROVIDER
} from './hosted-review-creation-blocking'
import {
  getCurrentBranchAndHead,
  getDefaultBaseRef,
  getHostedReviewUpstreamStatus,
  hasUncommittedChanges,
  hostedReviewExecutionContext,
  probeHostedReviewBaseRef,
  stripRefPrefix,
  type HostedReviewBaseProbe
} from './hosted-review-creation-git-state'
import { isProviderAuthenticated, reviewCopy } from './hosted-review-creation-provider'
import { hostedReviewSshConnectionId } from './hosted-review-execution-host'
import {
  hasHostedReviewLocalGitOptions,
  type HostedReviewExecutionOptions
} from './hosted-review-git-options'
import { renamedReviewHead } from './renamed-review-head'

async function prepareHostedReview(
  repoPath: string,
  executionHostId: ExecutionHostId,
  input: CreateHostedReviewInput,
  options: HostedReviewExecutionOptions = {}
): Promise<CreateHostedReviewResult | { base: string; head?: string; headOid: string | null }> {
  const requestedHead = input.head ? stripRefPrefix(input.head).trim() : ''
  const { branch: currentBranch, headOid } = await getCurrentBranchAndHead(
    repoPath,
    executionHostId,
    options
  )
  const copy = reviewCopy(input.provider)
  if (requestedHead && requestedHead !== currentBranch) {
    return {
      ok: false,
      code: 'validation',
      error: `Create ${copy.shortLabel} failed: switch back to the selected branch before creating a ${copy.reviewLabel}.`,
      reason: 'branch_changed'
    }
  }

  try {
    const [dirty, upstreamStatus, baseProbe] = await Promise.all([
      hasUncommittedChanges(repoPath, executionHostId, options),
      getHostedReviewUpstreamStatus(repoPath, executionHostId, options),
      probeHostedReviewBaseRef(input.base.trim(), repoPath, executionHostId, options)
    ])
    const submittedBase = normalizeHostedReviewBaseRef(baseProbe.ref)
    const eligibility = await getHostedReviewCreationEligibility(
      {
        repoPath,
        branch: requestedHead || currentBranch,
        base: input.base,
        hasUncommittedChanges: dirty,
        hasUpstream: upstreamStatus.hasUpstream,
        ahead: upstreamStatus.ahead,
        behind: upstreamStatus.behind,
        currentHeadOid: headOid,
        executionHostId,
        // Providers use submitted base verbatim; recheck remote resolvability at creation.
        enforceBaseOnRemote: true,
        expectedCodeCommitTarget: input.expectedCodeCommitTarget,
        ...options
      },
      baseProbe
    )
    if (
      input.expectedCodeCommitTarget &&
      eligibility.codeCommitTarget &&
      input.expectedCodeCommitTarget !== eligibility.codeCommitTarget.key
    ) {
      return CODECOMMIT_TARGET_CHANGED
    }
    // Recheck stale renderer eligibility in main before submission.
    const blocked = blockedEligibilityToCreateResult(eligibility, submittedBase)
    // Missing auth is the actionable root cause; retrying an unauthenticated lookup never succeeds.
    if (blocked && !blocked.ok && blocked.code === 'auth_required') {
      return blocked
    }
    // Unavailable lookup can hide a real review; refuse duplicate creation.
    if (eligibility.reviewLookupOutcome === 'unavailable') {
      return {
        ok: false,
        code: 'validation',
        error: `Create ${copy.shortLabel} failed: Orca could not confirm whether this branch already has a ${copy.reviewLabel}. Retry once the ${copy.providerName} lookup succeeds.`,
        reason: 'review_lookup_unavailable'
      }
    }
    const head = await renamedReviewHead(repoPath, currentBranch, upstreamStatus, options)
    return blocked ?? { base: baseProbe.ref, head, headOid }
  } catch (error) {
    console.warn('Hosted review creation preflight failed:', error)
    return {
      ok: false,
      code: 'validation',
      error: `Create ${copy.shortLabel} failed: could not verify branch status. Refresh source control and try again.`,
      reason: 'branch_status_unverified'
    }
  }
}

export async function getHostedReviewCreationEligibility(
  args: HostedReviewCreationEligibilityInput,
  preparedBase?: HostedReviewBaseProbe
): Promise<HostedReviewCreationEligibility> {
  const branch = stripRefPrefix(args.branch).trim()
  const provider = await detectHostedReviewProvider({
    repoPath: args.repoPath,
    executionHostId: args.executionHostId,
    ...hostedReviewExecutionContext(args)
  })
  // Read before the lookup, so credentials that arrive during it still count as new.
  const pendingCredentials =
    provider === 'gitea'
      ? await (await import('../gitea/first-credentials')).pendingFirstGiteaCredentials()
      : null
  // Preview may replace a local-only parent candidate with a remotely resolvable default.
  const requestedBase = args.base?.trim()
  const baseProbe = requestedBase
    ? (preparedBase ??
      (await probeHostedReviewBaseRef(requestedBase, args.repoPath, args.executionHostId, args)))
    : null
  const candidateBase = baseProbe?.ref ?? null
  const candidateBaseOnRemote = baseProbe?.onRemote === true
  let defaultBaseRef: string | null
  if (candidateBase && candidateBaseOnRemote) {
    defaultBaseRef = candidateBase
  } else {
    const repoDefaultBaseRef = await getDefaultBaseRef(args.repoPath, args.executionHostId, args)
    defaultBaseRef = repoDefaultBaseRef ?? candidateBase
  }
  const baseBranch = defaultBaseRef ? normalizeHostedReviewBaseRef(defaultBaseRef) : null
  const { review, reviewLookupOutcome, lookupError, codeCommitTarget } =
    await lookupReviewForCreation(provider, args, branch, baseBranch)
  const githubRepository =
    provider === 'github'
      ? await getOriginGitHubApiRepository(
          args.repoPath,
          hostedReviewSshConnectionId(args.executionHostId),
          args.localGitExecOptions
        ).catch(() => null)
      : null
  const baseResult = {
    provider,
    ...(codeCommitTarget && { codeCommitTarget }),
    review: review ? { number: review.number, url: review.url } : null,
    reviewLookupOutcome,
    defaultBaseRef,
    head: branch || null,
    ...(githubRepository && isDefaultGitHubHost(githubRepository.host)
      ? { stackedCreationSupported: true }
      : {})
  }

  if (!branch || branch === 'HEAD') {
    return { ...baseResult, canCreate: false, blockedReason: 'detached_head', nextAction: null }
  }
  if (review) {
    return {
      ...baseResult,
      canCreate: false,
      blockedReason: 'existing_review',
      nextAction: 'open_existing_review'
    }
  }
  if (!supportsHostedReviewCreation(provider)) {
    return {
      ...baseResult,
      canCreate: false,
      blockedReason: 'unsupported_provider',
      nextAction: null
    }
  }
  if (baseBranch && branch === baseBranch) {
    return { ...baseResult, canCreate: false, blockedReason: 'default_branch', nextAction: null }
  }
  if (args.hasUncommittedChanges) {
    return { ...baseResult, canCreate: false, blockedReason: 'dirty', nextAction: 'commit' }
  }
  if (args.hasUpstream === false) {
    return { ...baseResult, canCreate: false, blockedReason: 'no_upstream', nextAction: 'publish' }
  }
  if (args.hasUpstream !== true) {
    return { ...baseResult, canCreate: false, blockedReason: null, nextAction: null }
  }
  if ((args.behind ?? 0) > 0) {
    return { ...baseResult, canCreate: false, blockedReason: 'needs_sync', nextAction: 'sync' }
  }
  // Every answer below needs the token, and new credentials can also turn the lookup above around.
  if (await pendingCredentials?.changed) {
    return getHostedReviewCreationEligibility(args, baseProbe ?? undefined)
  }
  const authenticated = await isProviderAuthenticated(
    provider,
    args.repoPath,
    args.executionHostId,
    args,
    lookupError
  )
  if (!authenticated) {
    return {
      ...baseResult,
      canCreate: false,
      blockedReason: 'auth_required',
      nextAction: 'authenticate'
    }
  }
  if ((args.ahead ?? 0) > 0) {
    return { ...baseResult, canCreate: false, blockedReason: 'needs_push', nextAction: 'push' }
  }
  // Block local-only submitted bases because providers use them verbatim.
  if (args.enforceBaseOnRemote && baseProbe?.onRemote === false) {
    return {
      ...baseResult,
      canCreate: false,
      blockedReason: 'base_not_on_remote',
      nextAction: null
    }
  }
  // Unknown review existence cannot authorize Create.
  return {
    ...baseResult,
    canCreate: reviewLookupOutcome !== 'unavailable' && Boolean(baseBranch),
    blockedReason: null,
    nextAction: null
  }
}

export async function createHostedReview(
  repoPath: string,
  input: CreateHostedReviewInput,
  executionHostId: ExecutionHostId,
  options: HostedReviewExecutionOptions = {}
): Promise<CreateHostedReviewResult> {
  if (!supportsHostedReviewCreation(input.provider)) {
    return UNSUPPORTED_HOSTED_REVIEW_PROVIDER
  }
  const provider = await getForgeProviderForRepository({
    repoPath,
    executionHostId,
    ...hostedReviewExecutionContext(options)
  })
  if (provider?.id !== input.provider || !provider.createReview) {
    const copy = reviewCopy(input.provider)
    return {
      ok: false,
      code: 'unsupported_provider',
      error: `Creating ${copy.reviewLabel}s requires a ${copy.providerName} remote.`,
      reason: 'unsupported_provider'
    }
  }
  const prepared = await prepareHostedReview(repoPath, executionHostId, input, options)
  if ('ok' in prepared) {
    return prepared
  }
  const resolvedInput = { ...input, base: prepared.base, head: prepared.head ?? input.head }
  const executionOptions = hasHostedReviewLocalGitOptions(options) ? options : null
  const creationOptions =
    provider.id === 'gitea'
      ? { ...executionOptions, currentHeadOid: prepared.headOid }
      : executionOptions
  const result = creationOptions
    ? await provider.createReview(repoPath, resolvedInput, executionHostId, creationOptions)
    : await provider.createReview(repoPath, resolvedInput, executionHostId)
  if (result.ok) {
    // Retire long-lived negative answers immediately after Orca creates a review (#11532).
    invalidateHostedReviewBranchCache(repoPath, executionHostId)
  }
  return result
}
