import type { StateCreator } from 'zustand'
import type {
  CreateHostedReviewResult,
  CreateStackedHostedReviewResult,
  HostedReviewCreationEligibility,
  HostedReviewCreationEligibilityArgs,
  HostedReviewInfo
} from '../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { AppState } from '../../types'
import { deferAsyncActions } from '../../lazy-async-slice-actions'
import { nextLookupGeneration } from './refresh/lookup-generation-sequence'
import {
  getHostedReviewCacheKey,
  linkedReviewHintKey,
  type LinkedReviewHints
} from './hosted-review-cache-identity'
import {
  resolveHostedReviewRoute,
  hasNewerHostedReviewCacheEntry,
  hostedReviewOwnerIpcArgs,
  hostedReviewCallerSettlement,
  hostedReviewBranchLookupArgs,
  isFreshHostedReview,
  requestHostedReviewForBranch,
  isStaleMergedGitHubReviewForHead,
  shouldRefetchForLinkedHint,
  shouldRefetchGitHubScopedResultForNoHint,
  withCreationEligibilityTimeout,
  withHostedReviewCacheEntry,
  type CreateHostedReviewStoreInput,
  type CreateStackedHostedReviewStoreInput,
  type HostedReviewCacheEntry,
  type HostedReviewFetchOptions
} from './hosted-review-cache-state'
import { clearHostedReviewConflictingPrCache } from './hosted-review-pr-cache'
import {
  canJoinHostedReviewFlight,
  hostedReviewRequestKey,
  hostedReviewRequestGenerations as requestGenerations,
  inflightHostedReviewRequests,
  queueHostedReviewRevalidation,
  registerInflightHostedReviewRequest
} from './hosted-review-request-state'

export type HostedReviewSlice = {
  hostedReviewCache: Record<string, HostedReviewCacheEntry<HostedReviewInfo>>
  getHostedReviewCreationEligibility: (
    args: HostedReviewCreationEligibilityArgs
  ) => Promise<HostedReviewCreationEligibility>
  createHostedReview: (
    repoPath: string,
    input: CreateHostedReviewStoreInput
  ) => Promise<CreateHostedReviewResult>
  createStackedHostedReview: (
    repoPath: string,
    input: CreateStackedHostedReviewStoreInput
  ) => Promise<CreateStackedHostedReviewResult>
  fetchHostedReviewForBranch: (
    repoPath: string,
    branch: string,
    options?: HostedReviewFetchOptions & LinkedReviewHints
  ) => Promise<HostedReviewInfo | null>
}

export const createHostedReviewSlice: StateCreator<AppState, [], [], HostedReviewSlice> = (
  set,
  get
) => ({
  hostedReviewCache: {},

  getHostedReviewCreationEligibility: async (args) => {
    const route = resolveHostedReviewRoute(get().repos, args.repoPath, args)
    if (!route) {
      throw new Error('Unknown hosted review repository owner')
    }
    const { repo, target, rpc } = route
    if (rpc) {
      const {
        repoOwnerExecutionHostId: _ownerHostId,
        repoPath: _repoPath,
        repoId: _repoId,
        worktreePath: _worktreePath,
        ...runtimeArgs
      } = args
      return callRuntimeRpc<HostedReviewCreationEligibility>(
        target,
        'hostedReview.getCreationEligibility',
        { ...runtimeArgs, ...rpc },
        { timeoutMs: 30_000 }
      )
    }
    return withCreationEligibilityTimeout(
      window.api.hostedReview.getCreationEligibility({
        ...args,
        repoId: repo?.id ?? args.repoId,
        connectionId: repo?.connectionId ?? null
      })
    )
  },

  // User-triggered PR creation loads its runtime capability checks on first use.
  ...deferAsyncActions(
    () => import('./hosted-review-creation').then((m) => m.createHostedReviewCreation(get)),
    ['createHostedReview', 'createStackedHostedReview']
  ),

  fetchHostedReviewForBranch: async (
    repoPath,
    branch,
    options
  ): Promise<HostedReviewInfo | null> => {
    if (options?.taskFolderRoute) {
      const { target, worktreeId } = options.taskFolderRoute
      // Task members can be path-only. Use their host's review cache, never a same-path repo on another host.
      const args = {
        ...hostedReviewBranchLookupArgs(branch, options),
        taskFolderWorktreeId: worktreeId
      }
      const { review } = await requestHostedReviewForBranch(
        target,
        target.kind === 'environment' ? { repo: repoPath, ...args } : null,
        { repoPath, ...args }
      )
      return review
    }
    const repos = get().repos
    const route = resolveHostedReviewRoute(repos, repoPath, options)
    if (!route) {
      return null
    }
    const { repo, target, rpc } = route
    const cacheKey =
      options?.exactReviewKey ??
      getHostedReviewCacheKey(
        repoPath,
        branch,
        // Why settings: a known repo keys by its own host; only an unknown repo's key keeps today's scope.
        get().settings,
        options?.repoId ?? repo?.id,
        repo?.connectionId,
        repo?.executionHostId,
        repo !== undefined
      )
    const cached = get().hostedReviewCache[cacheKey]
    const hintKey = linkedReviewHintKey(options)
    const settingsKey = JSON.stringify(repo?.codeCommit)
    const requestKey = hostedReviewRequestKey(
      cacheKey,
      settingsKey ? `${hintKey}\0${settingsKey}` : hintKey
    )
    const ownsSettings = () =>
      repos === get().repos ||
      JSON.stringify(resolveHostedReviewRoute(get().repos, repoPath, options)?.repo?.codeCommit) ===
        settingsKey
    const linkedRefetch = shouldRefetchForLinkedHint(cached, hintKey)
    const scopedResultRefetch = shouldRefetchGitHubScopedResultForNoHint(cached, hintKey)
    const staleMergedHeadRefetch = isStaleMergedGitHubReviewForHead(cached, options?.currentHeadOid)
    const needsRefetch = linkedRefetch || scopedResultRefetch || staleMergedHeadRefetch
    if (!options?.userRefresh && !options?.force && !needsRefetch && isFreshHostedReview(cached)) {
      return cached.data
    }

    const currentHeadOid = options?.currentHeadOid ?? null
    const inflightRequest = inflightHostedReviewRequests.get(requestKey)
    const settleForCaller = hostedReviewCallerSettlement(
      () => get().hostedReviewCache[cacheKey],
      options
    )
    const startRequest = (): Promise<HostedReviewInfo | null> => {
      if (!ownsSettings()) {
        return Promise.resolve(null)
      }
      const generation = nextLookupGeneration()
      const requestStartedAt = Date.now()
      requestGenerations.set(cacheKey, generation)
      if (options?.exactReviewKey && cached) {
        set((state) => ({
          hostedReviewCache: {
            ...state.hostedReviewCache,
            [cacheKey]: { ...cached, stale: true }
          }
        }))
      }
      const requestStartedEntry = get().hostedReviewCache[cacheKey]
      const request = (async () => {
        try {
          const args = hostedReviewBranchLookupArgs(branch, options)
          const { review, readOutcome } = await requestHostedReviewForBranch(
            target,
            rpc ? { ...args, ...rpc } : null,
            { repoPath, ...hostedReviewOwnerIpcArgs(options), ...args },
            options?.background
          )
          if (!ownsSettings()) {
            return null
          }
          if (requestGenerations.get(cacheKey) === generation) {
            set((state) => {
              if (
                hasNewerHostedReviewCacheEntry(
                  state.hostedReviewCache,
                  cacheKey,
                  requestStartedAt,
                  requestStartedEntry
                )
              ) {
                return state
              }
              const currentPRCache = state.prCache ?? {}
              const prCache = options?.exactReviewKey
                ? currentPRCache
                : clearHostedReviewConflictingPrCache({
                    cache: currentPRCache,
                    review,
                    repoPath,
                    repoId: options?.repoId ?? repo?.id,
                    branch,
                    settings: get().settings,
                    repo
                  })
              return {
                ...(prCache === currentPRCache ? {} : { prCache }),
                hostedReviewCache: withHostedReviewCacheEntry(state.hostedReviewCache, cacheKey, {
                  data: review,
                  fetchedAt: Date.now(),
                  linkedReviewHintKey: hintKey,
                  // Cache hits, fallbacks and older hosts' bare replies keep the newest one already seen.
                  providerReadGeneration:
                    readOutcome === 'provider'
                      ? generation
                      : state.hostedReviewCache[cacheKey]?.providerReadGeneration,
                  // Why: fallback PR hints come from this branch's PR cache; preserve that provenance separately from request identity.
                  ...(review?.provider === 'github' &&
                  options?.linkedGitHubPR == null &&
                  options?.linkedGitLabMR == null &&
                  options?.linkedBitbucketPR == null &&
                  options?.linkedAzureDevOpsPR == null &&
                  options?.linkedGiteaPR == null &&
                  options?.linkedCodeCommitPR == null
                    ? { branchLookupGitHubPRNumber: review.number }
                    : {})
                })
              }
            })
          }
          return review
        } catch (error) {
          // Transient timeout/rate-limit/git failures are not definitive misses: preserve last review and retry next visible poll instead of hiding for TTL.
          // A stopped WSL distro's refusal (E9) also lands here; it is logged too, and the review kept.
          console.error('Failed to fetch hosted review:', error)
          throw error
        } finally {
          const activeRequest = inflightHostedReviewRequests.get(requestKey)
          if (activeRequest?.generation === generation) {
            inflightHostedReviewRequests.delete(requestKey)
            if (requestGenerations.get(cacheKey) === generation) {
              requestGenerations.delete(cacheKey)
            }
          }
        }
      })()

      registerInflightHostedReviewRequest(requestKey, {
        promise: request,
        options,
        currentHeadOid,
        generation,
        startedAt: requestStartedAt
      })
      return request
    }

    if (
      !options?.userRefresh &&
      !options?.force &&
      !needsRefetch &&
      options?.staleWhileRevalidate &&
      cached !== undefined &&
      cached.data !== null
    ) {
      // Render cached PR metadata during quiet quota-bound refreshes.
      queueHostedReviewRevalidation(requestKey, startRequest, inflightRequest)
      return cached.data
    }

    if (inflightRequest && canJoinHostedReviewFlight(inflightRequest, options)) {
      return settleForCaller(inflightRequest.promise)
    }

    return settleForCaller(startRequest())
  }
})
