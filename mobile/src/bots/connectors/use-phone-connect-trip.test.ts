import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CONNECTOR_SIGN_IN_ON_PHONE_RUNTIME_CAPABILITY } from '../../../../src/shared/bot-runtime-capabilities'
import {
  createFakeRpcClient,
  type FakeRpcClient
} from '../../mobile-web-shell/test-support/bridge-host-test-fakes'
import { sendHostStatusRead } from '../../query/host-status-query'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { usePastedGoogleSignIn } from './connect-in-phone-browser'
import { usePhoneConnectTrips } from './use-phone-connect-trip'

const opened = vi.hoisted((): string[] => [])
vi.mock('../../platform/external-links/external-link', () => ({
  canOpenExternalLink: () => true,
  openExternalLink: async (url: string) => {
    opened.push(url)
    return true
  }
}))

type Trips = ReturnType<typeof usePhoneConnectTrips>
type Pasted = ReturnType<typeof usePastedGoogleSignIn>
let trips: Trips | null = null
let pasted: Pasted | null = null
let renderer: ReactTestRenderer | null = null

function Harness({ client }: { client: RpcClient }) {
  trips = usePhoneConnectTrips(client, 'wt-1', { show: () => {}, reopen: () => {} })
  const here =
    trips.current?.source === 'google' && trips.current.trip.status === 'waiting'
      ? (trips.current.trip.here ?? null)
      : null
  pasted = usePastedGoogleSignIn(here, trips.finish, () => trips?.cancel('google'))
  return null
}

let answered = 0
/** Answers the oldest request still open, which must be `method`; returns its params. */
async function answer(client: FakeRpcClient, method: string, result: unknown): Promise<unknown> {
  const request = client.requests[answered]
  expect(request?.method).toBe(method)
  answered += 1
  await act(async () => {
    request!.resolve({ id: `rpc-${answered}`, ok: true, result, _meta: { runtimeId: 'r1' } })
  })
  return request!.args[1]
}

async function connected(capabilities: string[]): Promise<FakeRpcClient> {
  const client = createFakeRpcClient({ getLastConnectedAt: () => 1, getGeneration: () => 1 })
  void sendHostStatusRead(client)
  await answer(client, 'status.get', { capabilities })
  await act(async () => {
    renderer = create(createElement(Harness, { client }))
  })
  trips!.shown.current = { source: 'google', refresh: async () => {} }
  return client
}

beforeEach(() => {
  answered = 0
  opened.length = 0
})
afterEach(() => {
  act(() => renderer?.unmount())
  renderer = null
  trips = null
  pasted = null
})

it("moves only Google's page to this phone's browser; the pasted address finishes the host's own flow", async () => {
  const client = await connected([CONNECTOR_SIGN_IN_ON_PHONE_RUNTIME_CAPABILITY])
  const google = 'https://accounts.google.com/o/oauth2/v2/auth?state=g'
  await act(async () => trips!.start({ source: 'google' }))
  await answer(client, 'google.signIn.start', {
    flowId: 'f1',
    revision: 1,
    phase: 'waiting',
    prompt: { authorizeUrl: google }
  })
  await answer(client, 'browser.tabCreate', null)
  expect(opened).toEqual([google])
  expect(trips!.current?.trip).toMatchObject({ status: 'waiting', here: google })
  expect(client.requests[answered]?.method).toBe('google.signIn.wait')

  const address = 'http://127.0.0.1:5000/callback?state=g&code=c'
  void trips!.finish!(address)
  expect(client.requests.at(-1)?.method).toBe('google.finishSignIn')
  expect(client.requests.at(-1)?.args[1]).toEqual({ flowId: 'f1', address })
})

it('resets Google paste state on retry after a failed token exchange', async () => {
  const client = await connected([CONNECTOR_SIGN_IN_ON_PHONE_RUNTIME_CAPABILITY])
  const google1 = 'https://accounts.google.com/o/oauth2/v2/auth?state=g1'
  await act(async () => trips!.start({ source: 'google' }))
  await answer(client, 'google.signIn.start', {
    flowId: 'f1',
    revision: 1,
    phase: 'waiting',
    prompt: { authorizeUrl: google1 }
  })
  await answer(client, 'browser.tabCreate', null)
  expect(pasted!.attempt).toEqual({ url: google1, finishing: false })

  const wait1 = client.requests[answered]
  expect(wait1?.method).toBe('google.signIn.wait')
  answered += 1

  const address1 = 'http://127.0.0.1:5000/google/callback?state=g1&code=c1'
  act(() => pasted!.finish(address1))
  expect(pasted!.attempt).toEqual({ url: google1, finishing: true })
  await answer(client, 'google.finishSignIn', {
    flowId: 'f1',
    revision: 2,
    phase: 'verifying'
  })
  await act(async () => {
    wait1!.resolve({
      id: 'rpc-wait-1',
      ok: true,
      result: { flowId: 'f1', revision: 3, phase: 'failed', error: 'exchange failed' },
      _meta: { runtimeId: 'r1' }
    })
  })
  expect(trips!.current?.trip).toEqual({ status: 'failed', error: 'exchange failed' })

  const google2 = 'https://accounts.google.com/o/oauth2/v2/auth?state=g2'
  await act(async () => trips!.start({ source: 'google' }))
  await answer(client, 'google.signIn.start', {
    flowId: 'f2',
    revision: 1,
    phase: 'waiting',
    prompt: { authorizeUrl: google2 }
  })
  await answer(client, 'browser.tabCreate', null)
  expect(pasted!.attempt).toEqual({ url: google2, finishing: false })
  expect(pasted!.error).toBeNull()

  const address2 = 'http://127.0.0.1:5000/google/callback?state=g2&code=c2'
  act(() => pasted!.finish(address2))
  expect(client.requests.at(-1)?.method).toBe('google.finishSignIn')
  expect(client.requests.at(-1)?.args[1]).toEqual({ flowId: 'f2', address: address2 })
})
