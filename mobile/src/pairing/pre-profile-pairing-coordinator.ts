import { Platform } from 'react-native'
import { connect, type ConnectOptions } from '../transport/rpc/direct-rpc-connect'
import { AUTH_REJECTED } from '../transport/rpc/rpc-client-authentication-retry'
import {
  hostStatusProbe,
  readProbedHostStatus
} from '../transport/connection/host-status-probe-operations'
import { resolvePairingHostIdentity, savePairedHost } from '../host-catalog/host-store'
import { recordHostDescriptorFromStatus } from '../host-descriptors/host-descriptor-recorder'
import { activateHostDeviceKey } from '../host-credentials/host-device-key-store'
import { exchangePairingTicket } from './pairing-ticket-exchange'
import {
  commitPairedHostWithDeviceKey,
  finalizeMobilePairingCredential,
  registerFreshMobileDeviceKey,
  type RegistrationLogger
} from './mobile-device-key-registration'
import { assertMobilePairingOffer } from './mobile-pairing-offer-scope'
import { PairingCodeRejectedError } from './pairing-failure-message'
import { createPairingStageDeadline } from './pairing-stage-deadline'
import type { PairingOffer } from './pairing'

export type PreProfilePairingAttempt = {
  readonly result: Promise<{ hostId: string }>
  readonly timedOut: boolean
  dispose(): void
}

const defaultDependencies = {
  connectDirect: connect,
  resolveHostIdentity: resolvePairingHostIdentity,
  savePairedHost,
  recordDescriptorFromStatus: recordHostDescriptorFromStatus,
  exchangeTicket: exchangePairingTicket,
  registerDeviceKey: registerFreshMobileDeviceKey,
  activateDeviceKey: activateHostDeviceKey,
  now: Date.now,
  platform: Platform.OS
}

let logSequence = 0

export function startPreProfilePairing(args: {
  offer: PairingOffer
  timeoutMs: number
  connectOptions?: ConnectOptions
  dependencies?: Partial<typeof defaultDependencies>
}): PreProfilePairingAttempt {
  const dependencies = { ...defaultDependencies, ...args.dependencies }
  const { offer, connectOptions } = args
  let client: ReturnType<typeof connect> | null = null
  let disposed = false
  let timedOut = false
  const deadline = createPairingStageDeadline(args.timeoutMs, () => {
    timedOut = true
    dispose()
  })

  function dispose(): void {
    disposed = true
    deadline.stop()
    client?.close()
    client = null
  }

  function assertActive(): void {
    if (disposed) {
      throw new Error('mobile pairing cancelled')
    }
  }

  const log: RegistrationLogger = (level, message, detail) => {
    connectOptions?.onLog?.({
      id: `pair-log-${++logSequence}`,
      ts: Date.now(),
      level,
      message,
      detail
    })
  }

  async function pair(): Promise<{ hostId: string }> {
    assertMobilePairingOffer(offer)
    const now = dependencies.now()
    const { id: hostId, name } = await dependencies.resolveHostIdentity(
      offer.publicKeyB64,
      `host-${now}`
    )
    assertActive()
    const direct = dependencies.connectDirect(
      offer.endpoint,
      offer.deviceToken,
      offer.publicKeyB64,
      connectOptions
    )
    client = direct
    const reply = await hostStatusProbe.request(direct)
    assertActive()
    if (!reply.ok && reply.error.code === 'unauthorized') {
      throw new PairingCodeRejectedError()
    }
    const answered = readProbedHostStatus(reply)
    if (!answered) {
      throw new Error('desktop refused the pairing status request')
    }
    deadline.arm()
    const { status } = answered
    const { deviceToken, registeredKey } = await finalizeMobilePairingCredential({
      platform: dependencies.platform,
      client: direct,
      capabilities: status?.capabilities,
      ticket: offer.deviceToken,
      log,
      registerDeviceKey: dependencies.registerDeviceKey,
      exchangeTicket: () =>
        dependencies.exchangeTicket({ client: direct, status, ticket: offer.deviceToken, log })
    })
    assertActive()
    await commitPairedHostWithDeviceKey({
      host: {
        id: hostId,
        name,
        endpoint: offer.endpoint,
        deviceToken,
        publicKeyB64: offer.publicKeyB64,
        lastConnected: now
      },
      registeredKey,
      activateDeviceKey: dependencies.activateDeviceKey,
      savePairedHost: dependencies.savePairedHost
    })
    if (status) {
      try {
        dependencies.recordDescriptorFromStatus(hostId, status)
      } catch {
        // A display-name update cannot undo a saved pairing.
      }
    }
    return { hostId }
  }

  deadline.arm()
  const result = pair()
    .catch((error: unknown) => {
      if (timedOut) {
        throw new Error('mobile pairing timed out')
      }
      if (error instanceof Error && error.message === AUTH_REJECTED) {
        throw new PairingCodeRejectedError()
      }
      throw error
    })
    .finally(dispose)

  return {
    result,
    get timedOut() {
      return timedOut
    },
    dispose
  }
}
