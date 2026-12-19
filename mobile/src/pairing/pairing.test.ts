import { expect, it } from 'vitest'
import { parsePairingCode } from './pairing'
import { assertMobilePairingOffer, RuntimeAccessLinkError } from './mobile-pairing-offer-scope'

const direct = {
  v: 2,
  endpoint: 'ws://192.168.1.8:6768',
  deviceToken: 'legacy-token',
  publicKeyB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
}

function code(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

it('retains the pinned direct offer in old QR links even when the cloud invite is stale', () => {
  const mixed = code({ ...direct, relay: { inviteExpiresAt: 1, inviteToken: 'expired' } })
  expect(parsePairingCode('orca://pair#' + mixed)).toEqual(direct)
  expect(parsePairingCode(code(direct))).toEqual(direct)
  const tailnet = { ...direct, scope: 'mobile', endpoint: 'wss://studio.example.ts.net/orca' }
  expect(parsePairingCode('orcax://pair?code=' + code(tailnet))).toEqual(tailnet)
})

it('requires a WebSocket address with no embedded credentials and preserves scope checks', () => {
  for (const endpoint of [
    undefined,
    'https://cell.example',
    'ws://user@host',
    'ws://:9',
    'ws://host:0'
  ]) {
    expect(parsePairingCode(code({ ...direct, endpoint, relay: {} }))).toBeNull()
  }
  const otherClient = parsePairingCode(code({ ...direct, scope: 'runtime' }))
  expect(() => assertMobilePairingOffer(otherClient!)).toThrow(RuntimeAccessLinkError)
})
