import { AppState } from 'react-native'
import { setKeptBotsRevoked } from '../../src/bots/hosts/kept-server-bot-listings'
import {
  setHostPairingRefused,
  setHostReachesOffLan
} from '../../src/host-descriptors/direct-pairing-installations'
import { createOrcaQueryClient } from '../../src/query/orca-query-client'
import { watchHostRevocation } from '../../src/transport/connection/host-revocation-watch'
import { createStableLogicalRpcClient } from '../../src/transport/connection/stable-logical-rpc-client'
import { recordSocketDeadlineAppState } from '../../src/transport/connection/socket-deadline-clock'
import { readvertiseOnPageChange } from '../../src/transport/connection/mobile-runtime-capability-negotiation'
import { directPathForEndpoint } from '../../src/transport/relay/mobile-direct-endpoint-probe'
import { prepareMobileDeviceKeyAuthSession } from '../../src/transport/encryption/mobile-device-key-auth-session'
import { connect } from '../../src/transport/rpc/direct-rpc-connect'
import { forgetNativeHostQueries } from './services'
import { setWorkspaceCacheRevoked } from './workspace-store'

export const queryClient = createOrcaQueryClient()

export function openHostLogicalClient(host, onLog, options) {
  const direct = connect(host.endpoint, host.deviceToken, host.publicKeyB64, {
    ...options,
    hostId: host.id,
    onLog,
    prepareDeviceKeyAuth: (allowDeviceKey) =>
      prepareMobileDeviceKeyAuthSession({
        hostId: host.id,
        allowDeviceKey,
        deviceToken: host.deviceToken
      })
  })
  const path = directPathForEndpoint(host.endpoint)
  const client = createStableLogicalRpcClient(direct, path)
  setHostReachesOffLan(host.id, path === 'tailscale')
  const stopRevocation = watchHostRevocation(client, (revoked) => {
    setWorkspaceCacheRevoked(host.id, revoked)
    setHostPairingRefused(host.id, revoked)
    setKeptBotsRevoked(host.id, revoked)
    if (revoked) {
      forgetNativeHostQueries(queryClient, host.id)
    }
  })
  const stop = readvertiseOnPageChange(host.id, client)
  const close = client.close
  client.close = () => {
    stopRevocation()
    stop()
    close()
  }
  return client
}

export function subscribeConnectionRevivalTriggers(notify) {
  recordSocketDeadlineAppState(AppState.currentState)
  const subscription = AppState.addEventListener('change', (state) => {
    recordSocketDeadlineAppState(state)
    if (state === 'active') {
      notify('app-resume')
    }
  })
  return () => subscription.remove()
}
