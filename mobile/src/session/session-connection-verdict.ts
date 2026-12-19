import {
  isConnectionOutage,
  verdictDisplayLabel,
  type ConnectionVerdict
} from '../transport/connection/connection-health'
import type { ConnectionState } from '../transport/connection/connection-state'
import { mobileSessionStatusLabel } from '../transport/connection/mobile-session-connection-copy'
import type { Translate } from '../i18n/mobile-i18n'
/** Verdicts the header shows at once, as the host header does: an outage or a refused pairing. */
export function isSessionErrorVerdict(verdict: ConnectionVerdict): boolean {
  return isConnectionOutage(verdict) || verdict.kind === 'auth-failed'
}

/** Whether the header and composer offer a redial: only for outages a redial can heal. */
export function sessionRetryAvailable(verdict: ConnectionVerdict, canReconnect: boolean): boolean {
  return canReconnect && isConnectionOutage(verdict)
}

/** The header's status line, or null while it shows the connected place label instead. */
export type SessionStatusLine = { label: string; withRetrySuffix: boolean } | null

export function sessionStatusLine(args: {
  verdict: ConnectionVerdict
  /** The calmed state: a short self-healing drop still reads connected. */
  presentedConnState: ConnectionState
  /** sessionRetryAvailable, so the suffix appears exactly when the line is a retry button. */
  retryShown: boolean
  t: Translate
}): SessionStatusLine {
  const { verdict } = args
  // Why: errors skip the calm window, like the host header; a short drop never produces one.
  if (isSessionErrorVerdict(verdict)) {
    return { label: verdictDisplayLabel(verdict, args.t), withRetrySuffix: args.retryShown }
  }
  if (args.presentedConnState === 'connected') {
    return null
  }
  return {
    label: mobileSessionStatusLabel(args.presentedConnState, args.t),
    withRetrySuffix: false
  }
}

/** The header dot: the calmed state with no verdict during a hidden drop, else the verdict's severity. */
export function sessionStatusDot(args: {
  verdict: ConnectionVerdict
  connState: ConnectionState
  presentedConnState: ConnectionState
}): { state: ConnectionState; verdict?: ConnectionVerdict } {
  const calmed = args.presentedConnState !== args.connState && !isSessionErrorVerdict(args.verdict)
  return calmed
    ? { state: args.presentedConnState }
    : { state: args.connState, verdict: args.verdict }
}
