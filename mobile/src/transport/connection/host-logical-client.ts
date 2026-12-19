import { AppState, Platform } from 'react-native'
import { setKeptBotsRevoked } from '../../bots/kept-server-bot-listings'
import { processDeviceStore } from '../../device-store/device-store'
import { connect } from '../rpc/direct-rpc-connect'
import type { RpcClient } from '../rpc/rpc-client-contract'
import { createStableLogicalRpcClient } from './stable-logical-rpc-client'
import type { ConnectionLogSink } from '../../diagnostics/connection/connection-log-types'
import type { HostProfile } from '../../host-catalog/host-profile'
import { directPathForEndpoint } from './mobile-direct-endpoint-probe'
import { createHostDirectEndpointFollower } from './host-direct-endpoint-follower'
import { watchHostRevocation } from './host-revocation-watch'
import {
  setHostPairingRefused,
  setHostReachesOffLan
} from '../../host-descriptors/direct-pairing-installations'
import { isTailscaleEndpoint } from '../../../../src/shared/remote-runtime/remote-runtime-tailscale-hint'
import { readvertiseOnPageChange } from './mobile-runtime-capability-negotiation'
import { watchHostDeviceKeyMigration } from '../../pairing/mobile-host-device-key-migration'
import { prepareMobileDeviceKeyAuthSession } from '../encryption/mobile-device-key-auth-session'

export function openHostLogicalClient(
  host: HostProfile,
  onLog: ConnectionLogSink,
  options?: { previouslyConnected?: boolean }
): RpcClient {
  const openDirect = (endpoint: string) =>
    connect(endpoint, host.deviceToken, host.publicKeyB64, {
      onLog,
      hostId: host.id,
      previouslyConnected: options?.previouslyConnected,
      prepareDeviceKeyAuth:
        Platform.OS === 'web'
          ? undefined
          : (allowDeviceKey) =>
              prepareMobileDeviceKeyAuthSession({
                hostId: host.id,
                allowDeviceKey,
                deviceToken: host.deviceToken
              })
    })
  const logical = createStableLogicalRpcClient(
    openDirect(host.endpoint),
    directPathForEndpoint(host.endpoint)
  )
  if (Platform.OS === 'web') {
    return logical
  }

  setHostReachesOffLan(host.id, isTailscaleEndpoint(host.endpoint))
  const endpoints = createHostDirectEndpointFollower({
    client: logical,
    hostId: host.id,
    saved: host,
    openDirect,
    isForeground: () => AppState.currentState === 'active',
    now: Date.now
  })
  const stopFollowing = logical.onStateChange((state) => {
    if (state === 'connected') {
      endpoints.onConnected()
    }
  })
  const appStateSubscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active') {
      endpoints.cancel()
    }
  })
  // A definite revocation (K6): cached screens go at once and stay gone until the desktop accepts this
  // phone again; drafts stay until the host is removed.
  const stopPageCapabilities = readvertiseOnPageChange(host.id, logical)
  const stopDeviceKeyMigration = watchHostDeviceKeyMigration(host.id, logical)
  const stopRevocationWipe = watchHostRevocation(logical, (revoked) => {
    const store = processDeviceStore()
    store.fenceHostCache(host.id, revoked)
    setKeptBotsRevoked(host.id, revoked)
    setHostPairingRefused(host.id, revoked)
    if (revoked) {
      void store.wipeHost(host.id, ['cache']).catch(() => undefined)
    }
  })
  const closeLogical = logical.close
  logical.close = () => {
    stopRevocationWipe()
    stopDeviceKeyMigration()
    stopPageCapabilities()
    appStateSubscription.remove()
    stopFollowing()
    endpoints.stop()
    closeLogical()
  }
  const notifyLogicalForeground = logical.notifyForeground
  logical.notifyForeground = (reason = 'focus') => {
    if (reason === 'network-change') {
      endpoints.onNetworkMoved()
    } else {
      endpoints.refresh()
    }
    notifyLogicalForeground(reason)
  }
  return logical
}
