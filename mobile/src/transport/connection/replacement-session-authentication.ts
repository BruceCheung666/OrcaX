import type { RpcClient } from '../rpc/rpc-client-contract'

// Cut over only after authenticated connected state; socket open alone is insufficient.
export function waitForAuthenticated(
  session: RpcClient,
  timeoutMs: number,
  shouldAbort?: () => boolean,
  subscribeAbort?: (check: () => void) => () => void
): Promise<void> {
  if (shouldAbort?.()) {
    return Promise.reject(new Error('migration superseded'))
  }
  if (session.getState() === 'connected') {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    let settled = false
    let unsubscribe: (() => void) | null = null
    let unsubscribeAbort: (() => void) | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    const abortIfSuperseded = (): boolean => {
      if (!shouldAbort?.()) {
        return false
      }
      finish()
      reject(new Error('migration superseded'))
      return true
    }
    // Why: armed before subscribing — a synchronous notification during registration
    // must find a timer to clear, or a settled wait leaves it running for 12s.
    timer = setTimeout(() => {
      finish()
      reject(new Error('replacement session authentication timed out'))
    }, timeoutMs)
    unsubscribe = session.onStateChange((state) => {
      if (abortIfSuperseded()) {
        return
      }
      if (state === 'connected') {
        finish()
        resolve()
      } else if (state === 'auth-failed' || state === 'disconnected') {
        finish()
        reject(new Error(`replacement session ${state}`))
      }
    })
    if (settled) {
      // Why: the notification fired inside onStateChange, before we held the handle.
      unsubscribe()
      unsubscribe = null
    }
    if (!settled && subscribeAbort) {
      unsubscribeAbort = subscribeAbort(() => {
        abortIfSuperseded()
      })
      if (settled) {
        unsubscribeAbort()
        unsubscribeAbort = null
      }
    }

    function finish(): void {
      if (settled) {
        return
      }
      settled = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      unsubscribe?.()
      unsubscribe = null
      unsubscribeAbort?.()
      unsubscribeAbort = null
    }
  })
}
