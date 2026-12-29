import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import {
  PausedAccountsSchema,
  type PausedAccounts
} from '../../../../../shared/settings/paused-accounts'
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../../../shared/agent-accounts/managed-account-types'
import type { RateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

// Mirrors RuntimeAccountController.getSnapshot() / the accounts.subscribe payload.
export type ProviderAccountsSnapshot = {
  claude: ClaudeRateLimitAccountsState
  codex: CodexRateLimitAccountsState
  rateLimits: RateLimitState | null
  // Partial local failures substitute empty state; that half is not an authoritative roster.
  failedProviders?: ('claude' | 'codex')[]
}

type HostRateLimits = RpcResultByMethod['accounts.list']['rateLimits']
type HostAccountsSnapshot = Omit<ProviderAccountsSnapshot, 'rateLimits'> & {
  rateLimits: HostRateLimits | null
}

export function hostRateLimits(state: HostRateLimits): RateLimitState {
  return { ...state, sub2api: state.sub2api ?? null }
}

export function hostAccountsSnapshot(snapshot: HostAccountsSnapshot): ProviderAccountsSnapshot {
  return {
    ...snapshot,
    rateLimits: snapshot.rateLimits ? hostRateLimits(snapshot.rateLimits) : null
  }
}

export type ProviderAccountsHandlers = {
  onSnapshot: (snapshot: ProviderAccountsSnapshot, pausedAccounts?: PausedAccounts | null) => void
  onSwitching?: (pausedAccounts: PausedAccounts | null) => void
  onError: (error: unknown) => void
  /** Remote only: the stream ended after its first snapshot, so later usage is unverifiable. */
  onClosedAfterSnapshot?: () => void
}

export type ProviderAccountsSubscriptionMessage = {
  type: 'ready' | 'snapshot' | 'switching' | 'end'
  snapshot?: HostAccountsSnapshot
  switching?: unknown
}

export function readPausedAccounts(switching: unknown): PausedAccounts | null | undefined {
  if (switching === null) {
    return null
  }
  if (
    !switching ||
    typeof switching !== 'object' ||
    !('automaticAccountSwitching' in switching) ||
    switching.automaticAccountSwitching !== true ||
    !('pausedAccounts' in switching)
  ) {
    return undefined
  }
  const parsed = PausedAccountsSchema.safeParse(switching.pausedAccounts)
  return parsed.success ? parsed.data : undefined
}
