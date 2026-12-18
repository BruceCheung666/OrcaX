import { isHostNotConnectedError } from '../../query/host-query-errors'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import {
  googleFinishSignIn,
  googleSignInCancel,
  googleSignInStart,
  googleSignInWait
} from './bot-connector-account-operations'
import type { GoogleSignInAsk } from './connector-pages'

/** The trip's page in Orca's browser on the host. */
export type ConnectSignInPage = { url: string; browserPageId: string | null }

export type PhoneConnectTrip =
  | { status: 'idle' }
  /** `here`: the page this phone's own browser opened, as nothing could show it in Orca's browser. */
  | { status: 'waiting'; since: number; page: ConnectSignInPage | null; here?: string }
  | { status: 'linked' }
  /** `errorCode`: the host's HOST_COPY code for `error`, when it sent one. */
  | { status: 'failed'; error: string; errorCode?: string }

export const HOST_OFFLINE = 'host_offline'
export const CANCELLED = 'cancelled'
export const EXPIRED = 'expired'
export const TRIP_MS = 10 * 60_000
export const RETRY_MS = 2_000
const WAIT_TIMEOUT_MS = 60_000
export const IDLE: PhoneConnectTrip = { status: 'idle' }
/** Google's sign-in ended without saying why. */
export const GOOGLE_SIGN_IN_FAILED = 'google_failed'

export const pause = () => new Promise((resolve) => setTimeout(resolve, RETRY_MS))

export type HostTripCancel = { cancel: () => void }

/** A trip's side on the host: its page and one wait (null while it still waits). */
export type HostTrip = HostTripCancel & {
  url: string
  wait: () => Promise<PhoneConnectTrip | null>
  /** Google's: the address this phone's browser ended on, which the host checks and finishes with. */
  finish?: (address: string) => Promise<void>
}
export type HostTripStart =
  | { ok: true; trip: HostTrip }
  | { ok: false; error: string; errorCode?: string }

type GoogleStatus = ReturnType<typeof googleSignInWait.interpret>

function googleEnd(status: GoogleStatus): PhoneConnectTrip | null {
  switch (status.phase) {
    case 'signedIn':
      return { status: 'linked' }
    case 'cancelled':
      return IDLE
    case 'failed':
      return {
        status: 'failed',
        error: status.error ?? GOOGLE_SIGN_IN_FAILED,
        ...(status.errorCode ? { errorCode: status.errorCode } : {})
      }
    default:
      return null
  }
}

/** Google's sign-in as the desktop runs it for a paired server: the host keeps the flow and its loopback,
 *  and its page opens in Orca's browser there. `started` gets the flow's cancel as soon as there is one, and
 *  only that cancels it: a later start for the same account resumes the same flow, so a stale wait never does. */
export async function beginGoogle(
  client: RpcClient,
  { account, services, currentApp }: GoogleSignInAsk,
  current: () => boolean,
  started: (cancel: HostTripCancel) => void
): Promise<HostTripStart> {
  let status: GoogleStatus
  try {
    status = googleSignInStart.interpret(
      await googleSignInStart.request(
        client,
        { account, services, currentApp },
        { failWhenDisconnected: true }
      )
    )
  } catch (error) {
    return {
      ok: false,
      error: isHostNotConnectedError(error)
        ? HOST_OFFLINE
        : error instanceof Error && error.message
          ? error.message
          : GOOGLE_SIGN_IN_FAILED
    }
  }
  const { flowId } = status
  const cancel = () => void googleSignInCancel.request(client, { flowId }).catch(() => {})
  // Cancelled or left while the host answered: nobody holds this flow yet, so it ends here, before the
  // next start (which waits on this one) could resume it.
  if (!current()) {
    await googleSignInCancel.request(client, { flowId }).catch(() => {})
    return { ok: false, error: CANCELLED }
  }
  started({ cancel })
  /** The flow's next state; null when the ask dropped, a failed trip when the host refuses it (it restarted). */
  const next = async (): Promise<GoogleStatus | PhoneConnectTrip | null> => {
    const reply = await googleSignInWait
      .request(client, { flowId, afterRevision: status.revision }, { timeoutMs: WAIT_TIMEOUT_MS })
      .catch(() => null)
    if (!reply) {
      return null
    }
    try {
      status = googleSignInWait.interpret(reply)
      return status
    } catch (error) {
      return {
        status: 'failed',
        error: error instanceof Error && error.message ? error.message : GOOGLE_SIGN_IN_FAILED
      }
    }
  }
  const until = Date.now() + TRIP_MS
  // Google's page comes once the host has picked the app to sign in through.
  for (;;) {
    const url = status.phase === 'waiting' ? status.prompt?.authorizeUrl : undefined
    const ended = googleEnd(status)
    if (!url && ended) {
      return ended.status === 'failed'
        ? { ok: false, error: ended.error, errorCode: ended.errorCode }
        : { ok: false, error: CANCELLED }
    }
    if (!current()) {
      return { ok: false, error: CANCELLED }
    }
    if (Date.now() > until) {
      cancel()
      return { ok: false, error: EXPIRED }
    }
    if (url) {
      return {
        ok: true,
        trip: {
          url,
          cancel,
          finish: async (address) => {
            googleFinishSignIn.interpret(
              await googleFinishSignIn.request(client, { flowId, address: address.trim() })
            )
          },
          wait: async () => {
            const read = await next()
            return read && 'flowId' in read ? googleEnd(read) : read
          }
        }
      }
    }
    const asked = Date.now()
    const read = await next()
    if (read && !('flowId' in read)) {
      return { ok: false, error: read.status === 'failed' ? read.error : CANCELLED }
    }
    if (read === null || Date.now() - asked < RETRY_MS) {
      await pause()
    }
  }
}
