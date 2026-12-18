export type ConnectorFailure = {
  ok: false
  /** null when no readable HTTP answer arrived: network loss, timeout, or a body that is not the contract. */
  status: number | null
  /** The cloud's error code, when it sent one. */
  error: string | null
  retryAfterMs: number | null
  /** The cloud's words for the owner, when it sent some. */
  message?: string
  /** The cloud's tag for its refusal, e.g. `features` on a hello_required for a feature change. */
  reason?: string
  /** The connector-token route still refused this sign-in after the shared session refresh. */
  sessionRefused?: true
}
/** No account to call as: signed out, switched away, or Orca quitting. */
export const SIGNED_OUT: ConnectorFailure = {
  ok: false,
  status: 401,
  error: 'signed_out',
  retryAfterMs: null
}

export type ConnectorResult<T> = { ok: true; value: T } | ConnectorFailure

export type ConnectorRequest = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  timeoutMs?: number
  signal?: AbortSignal
}

export const CONNECTOR_MAX_RETRY_AFTER_MS = 10 * 60_000
