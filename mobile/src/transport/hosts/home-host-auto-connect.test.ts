import { describe, expect, it } from 'vitest'
import type { HostProfile } from '../../host-catalog/host-profile'
import {
  createHomeAutoConnectStallState,
  HOME_AUTO_CONNECT_LIMIT,
  HOME_AUTO_CONNECT_MAX_HOSTS,
  reconcileHomeStallState,
  selectHomeAutoConnectHostIds,
  type HomeAutoConnectClientSnapshot,
  type HomeAutoConnectStallState
} from './home-host-auto-connect'
const host = (id: string, lastConnected: number): HostProfile => ({
  id,
  name: id,
  endpoint: `ws://192.168.1.${lastConnected % 250}:6768`,
  deviceToken: `tok-${id}`,
  publicKeyB64: `pk-${id}`,
  lastConnected
})
const snap = (
  hostId: string,
  o: Partial<HomeAutoConnectClientSnapshot> = {}
): HomeAutoConnectClientSnapshot => ({
  hostId,
  state: 'connecting',
  reconnectAttempts: 0,
  lastConnectedAt: null,
  ...o
})
const rec = (id: string, reconnectAttempts: number, lastConnectedAt: number | null = null) =>
  snap(id, { state: 'reconnecting', reconnectAttempts, lastConnectedAt })
const ok = (id: string, lastConnectedAt = 1_000) =>
  snap(id, { state: 'connected', lastConnectedAt })
const step = (
  s: HomeAutoConnectStallState,
  c: HomeAutoConnectClientSnapshot[],
  h: readonly HostProfile[],
  online = true
) => reconcileHomeStallState(s, c, h, HOME_AUTO_CONNECT_LIMIT, online)
const pick = (h: readonly HostProfile[], s: HomeAutoConnectStallState) =>
  selectHomeAutoConnectHostIds(h, HOME_AUTO_CONNECT_LIMIT, s.stalledHostIds)
describe('home-host-auto-connect', () => {
  it('admits host 4 after 3 direct failures, keeps it open during trickle retries, and reclaims on reconnect', () => {
    const hosts = [host('h1', 400), host('h2', 300), host('h3', 200), host('h4', 100)]
    const [h1, h3, h4] = [ok('h1'), ok('h3'), ok('h4', 2_000)]
    let s = step(createHomeAutoConnectStallState(), [h1, rec('h2', 2), h3], hosts)
    expect(s.stalledHostIds.size).toBe(0)
    s = step(s, [h1, rec('h2', 3), h3], hosts)
    expect(pick(hosts, s)).toEqual(['h1', 'h2', 'h3', 'h4'])
    s = step(s, [h1, snap('h2', { state: 'connecting', reconnectAttempts: 4 }), h3, h4], hosts)
    expect(pick(hosts, s)).toEqual(['h1', 'h2', 'h3', 'h4'])
    s = step(s, [h1, ok('h2', 3_000), h3, h4], hosts)
    expect([s.stalledHostIds.size, pick(hosts, s)]).toEqual([0, ['h1', 'h2', 'h3']])
  })
  it('allows a restarting direct host six attempts but frees a refused pairing immediately', () => {
    const hosts = [host('h1', 400), host('h2', 300), host('h3', 200), host('h4', 100)]
    const state = step(
      createHomeAutoConnectStallState(),
      [rec('h1', 5, 500), snap('h2', { state: 'auth-failed' })],
      hosts
    )
    expect([...state.stalledHostIds]).toEqual(['h2'])
    expect([...step(state, [rec('h1', 6, 500)], hosts).stalledHostIds].sort()).toEqual(['h1', 'h2'])
  })
  it('counts fresh failures after offline periods (including attempt resets), avoids churn, and caps waves at 6', () => {
    const empty = createHomeAutoConnectStallState()
    const many = Array.from({ length: 10 }, (_, i) => host(`h${i + 1}`, 1_000 - i * 100))
    const wave1 = pick(many, empty)
    const allRec = (ids: string[], n: number) => ids.map((id) => rec(id, n))
    expect([wave1, step(empty, [rec('h5', 5)], many)]).toEqual([['h1', 'h2', 'h3'], empty])
    let s = step(empty, allRec(wave1, 8), many, false)
    s = step(s, [rec('h1', 9), rec('h2', 1), rec('h3', 1)], many, true)
    expect(s.stalledHostIds.size).toBe(0)
    s = step(s, [rec('h1', 11), rec('h2', 3), rec('h3', 3)], many, true)
    const wave2 = pick(many, s)
    expect(wave2).toEqual(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
    expect(wave2).toHaveLength(HOME_AUTO_CONNECT_MAX_HOSTS)
    const recovered = step(
      step(s, allRec(wave2, 11), many),
      wave1.map((id) => ok(id, 5_000)),
      many
    )
    expect(recovered.stalledHostIds.size).toBe(0)
  })
})
