import { useState } from 'react'
import { CONNECTOR_SIGN_IN_ON_PHONE_RUNTIME_CAPABILITY } from '../../../../src/shared/bot-runtime-capabilities'
import { readConnectionStatusProbe } from '../../transport/connection/runtime-status-probe'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { BotToolPhoneSignIn } from '../tools/use-bot-tool-phone-sign-in'
import { useSignInLinkCopy } from '../tools/use-sign-in-link-copy'
import type { HostTrip, HostTripStart } from './connect-host-trip'
import { GOOGLE_LINK_HOSTS, openConnectorLink } from './connector-link'

export function signInHere(client: RpcClient, host: HostTrip): HostTripStart | null {
  const capabilities = readConnectionStatusProbe(client)?.capabilities
  if (!capabilities?.includes(CONNECTOR_SIGN_IN_ON_PHONE_RUNTIME_CAPABILITY)) {
    return null
  }
  return openConnectorLink(host.url, GOOGLE_LINK_HOSTS) ? { ok: true, trip: host } : null
}

/** Google's page in this phone's browser, as a tool's paste-back sign-in: the host finishes with the address. */
export function usePastedGoogleSignIn(
  url: string | null,
  finish: ((address: string) => Promise<void>) | null,
  cancel: () => void
): BotToolPhoneSignIn {
  // Scoped to one attempt's URL and finish callback so retries start unlocked and late failures are dropped.
  const [state, setState] = useState<{
    url: string
    finish: (address: string) => Promise<void>
    finishing: boolean
    error: string | null
  } | null>(null)
  const sameAttempt =
    url !== null && finish !== null && state?.url === url && state.finish === finish
  const finishing = sameAttempt && state.finishing
  const error = sameAttempt ? state.error : null
  const linkCopy = useSignInLinkCopy(url)
  return {
    attempt: url ? { url, finishing } : null,
    failure: undefined,
    error,
    starting: false,
    start: () => {},
    finish: (address) => {
      if (!url || !finish || finishing) {
        return
      }
      const attemptUrl = url
      const attemptFinish = finish
      setState({ url: attemptUrl, finish: attemptFinish, finishing: true, error: null })
      // The trip's wait ends the page once the host signed in; a refused address spends nothing.
      attemptFinish(address).catch((caught: unknown) => {
        const message = caught instanceof Error && caught.message ? caught.message : String(caught)
        setState((current) =>
          current?.url === attemptUrl && current.finish === attemptFinish
            ? { url: attemptUrl, finish: attemptFinish, finishing: false, error: message }
            : current
        )
      })
    },
    openAgain: () => {
      if (url) {
        openConnectorLink(url, GOOGLE_LINK_HOSTS)
      }
    },
    cancel,
    ...linkCopy
  }
}
