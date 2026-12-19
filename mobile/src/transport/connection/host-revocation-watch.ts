import type { StableLogicalRpcClient } from './stable-logical-rpc-client'

/**
 * Reports a revocation each time the desktop is found to have revoked this phone (K6), and its end only
 * once the phone authenticates again: a rebuilt client that is still dialing proves nothing.
 */
export function watchHostRevocation(
  client: Pick<StableLogicalRpcClient, 'getState' | 'onStateChange'>,
  onChange: (revoked: boolean) => void
): () => void {
  let revoked = false
  const check = (): void => {
    if (!revoked && client.getState() === 'auth-failed') {
      revoked = true
      onChange(true)
    } else if (client.getState() === 'connected') {
      revoked = false
      onChange(false)
    }
  }
  check()
  return client.onStateChange(check)
}
