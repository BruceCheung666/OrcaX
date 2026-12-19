import { isTailscaleEndpoint } from '../../../../src/shared/remote-runtime/remote-runtime-tailscale-hint'
import type { Translate } from '../../i18n/mobile-i18n'
import type { ConnectionState } from './connection-state'

// Absorb brief wake/network failures before warning; keep unreachable aligned with the retry loop’s GIVE_UP_AFTER_ATTEMPTS.
// After a prior success, stale time distinguishes a changed/unreachable host from a transient drop.
const WARNING_ATTEMPTS = 3
const UNREACHABLE_ATTEMPTS = 12
const STALE_SINCE_LAST_CONNECT_MS = 60_000

/** A redial still inside the attempts the UI calls connecting, before it warns the host is unreachable. */
export function isEarlyConnectRetry(
  state: ConnectionState,
  readReconnectAttempts: () => number
): boolean {
  return state === 'reconnecting' && readReconnectAttempts() < WARNING_ATTEMPTS
}

export type ConnectionVerdict =
  | { kind: 'normal'; label: string; dialing?: boolean }
  | { kind: 'warning'; label: string; hint?: string }
  | {
      kind: 'unreachable'
      label: string
      reason: 'never-connected' | 'stale'
      hint?: string
    }
  | { kind: 'auth-failed'; label: string }

// Recompute staleness against now; lastConnectedAt itself is a fixed timestamp.
export function classifyConnection(
  args: {
    state: ConnectionState
    reconnectAttempts: number
    lastConnectedAt: number | null
    // A pinned endpoint enables Tailscale-specific hints.
    endpoint?: string | null
    nowMs?: number
  },
  t: Translate
): ConnectionVerdict {
  const { state, reconnectAttempts, lastConnectedAt } = args
  const now = args.nowMs ?? Date.now()
  const hint = isTailscaleEndpoint(args.endpoint)
    ? t('connection.connectionHealth.tailscaleHint', 'check Tailscale')
    : undefined
  // An unrecognized pairing needs re-pairing, not more retries.
  if (state === 'auth-failed') {
    return {
      kind: 'auth-failed',
      label: t(
        'connection.connectionHealth.pairingInvalid',
        'Pairing invalid — re-pair with your desktop'
      )
    }
  }

  if (state === 'connected') {
    return {
      kind: 'normal',
      label: t('connection.connectionHealth.connected', 'Connected')
    }
  }

  if (state === 'disconnected') {
    return {
      kind: 'normal',
      label: t('connection.connectionHealth.disconnected', 'Disconnected')
    }
  }

  // Apply escalation through every redial state so failures cannot revert to Connecting during each attempt.
  if (reconnectAttempts >= UNREACHABLE_ATTEMPTS) {
    if (lastConnectedAt == null) {
      return {
        kind: 'unreachable',
        label: t('connection.connectionHealth.desktopUnreachable', "Can't reach desktop"),
        reason: 'never-connected',
        hint
      }
    }
    if (now - lastConnectedAt >= STALE_SINCE_LAST_CONNECT_MS) {
      return {
        kind: 'unreachable',
        label: t('connection.connectionHealth.desktopUnreachable', "Can't reach desktop"),
        reason: 'stale',
        hint
      }
    }
  }

  if (reconnectAttempts >= WARNING_ATTEMPTS) {
    return {
      kind: 'warning',
      label: t('connection.connectionHealth.connectFailed', "Can't connect"),
      hint
    }
  }

  return {
    kind: 'normal',
    label:
      state === 'reconnecting'
        ? t('connection.connectionHealth.reconnecting', 'Reconnecting…')
        : t('connection.connectionHealth.connecting', 'Connecting…'),
    dialing: true
  }
}

// Retries the user should hear about; auth-failed has its own re-pair remedy.
export function isConnectionOutage(
  verdict: ConnectionVerdict
): verdict is Extract<ConnectionVerdict, { kind: 'warning' | 'unreachable' }> {
  return verdict.kind === 'warning' || verdict.kind === 'unreachable'
}

export function isConnectionDialing(verdict: ConnectionVerdict): boolean {
  return verdict.kind === 'normal' && verdict.dialing === true
}

export function verdictDisplayLabel(verdict: ConnectionVerdict, t: Translate): string {
  if (isConnectionOutage(verdict) && verdict.hint) {
    return t('connection.connectionHealth.labelWithHint', '{{label}} — {{hint}}', {
      label: verdict.label,
      hint: verdict.hint
    })
  }
  return verdict.label
}
