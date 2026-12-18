import type { MobilePairingConnectionMode } from '../../../../shared/remote-runtime/pairing/mobile-pairing-connection-mode'
import { NETWORK_EXPOSURE_FAILED_GUIDANCE } from './pairing/network/network-exposure-guidance'
import { createOwnerPairingAdminContext } from './pairing/pairing-offer-requests'
import { hasPendingMobileOfferRequiringRotation } from './pairing/pairing-offer-expiry'
import {
  createDelegatedPhoneServerOffer,
  createPairedDesktopMobileOffer,
  listPairedDesktopMobileDevices,
  revokePairedDesktopMobileDevice
} from './pairing/delegated-phone-server-offers'
import { mayMintDelegatedDevices } from './pairing/delegated-mobile-devices'
import type { AuthenticatedMobileSocket } from '../mobile/mobile-socket-wiring'
import type { DeviceEntry } from './pairing/device-entry'
import type { RuntimePairingReach } from '../../../../shared/remote-runtime/pairing/runtime-pairing-reach'
import type { PairingAdminRpcContext, RpcContext } from '../core'
import { RuntimeRpcPairing } from './runtime-rpc-pairing'
import {
  DEVICE_REGISTRY_UNAVAILABLE_GUIDANCE,
  pairingUnavailable,
  type MobilePairingOffer,
  type MobilePairingOfferArgs
} from './runtime-rpc-pairing-types'

export class RuntimeRpcMobilePairing extends RuntimeRpcPairing {
  protected override ownerPairingAdmin(): PairingAdminRpcContext {
    return createOwnerPairingAdminContext({
      server: this,
      listDevices: () => this.listPairingDevices(),
      revokeDevice: (deviceId) => this.revokePairingDevice(deviceId),
      setOriginClientInstance: (deviceId, id) =>
        this.deviceRegistry?.setOriginClientInstance(deviceId, id),
      onOfferCreated: (notification) => this.emitDesktopPairingNotification(notification)
    })
  }

  protected override delegatedPhoneServerOffers(
    device: DeviceEntry
  ): RpcContext['delegatedPhoneServerOffers'] {
    // Only a phone a paired desktop relays here; its own pairings chain to that row.
    if (device.scope !== 'mobile' || !device.parentDeviceId) {
      return undefined
    }
    return { create: (params) => createDelegatedPhoneServerOffer(this, device, params) }
  }

  protected override pairedDesktopMobileOffers(
    device: DeviceEntry,
    authenticatedSocket: AuthenticatedMobileSocket | undefined
  ): RpcContext['pairedDesktopMobileOffers'] {
    // A top-level runtime pairing, a browser's included: the phone's scope is narrower than the
    // caller's and goes when the caller is revoked. Never a phone, session-only key or relayed child.
    if (!mayMintDelegatedDevices(device)) {
      return undefined
    }
    const originClientInstanceId = authenticatedSocket
      ? this.declaredDesktopClients.instanceOf(authenticatedSocket.connectionId)
      : undefined
    return {
      create: (params) =>
        createPairedDesktopMobileOffer(this, device, params, undefined, originClientInstanceId),
      listMobile: () => listPairedDesktopMobileDevices(this.readPairingDevices(), device.deviceId),
      revokeMobile: (deviceId) =>
        revokePairedDesktopMobileDevice(this.readPairingDevices(), device.deviceId, deviceId, (d) =>
          this.revokeDeviceEntry(d)
        )
    }
  }

  async createMobilePairingOffer(args: MobilePairingOfferArgs): Promise<MobilePairingOffer> {
    if (args.reach === 'relay') {
      return pairingUnavailable('invalid_advertised_endpoint', 'Choose a direct pairing address.')
    }
    // Network pairing opts into LAN exposure before advertising a direct endpoint.
    try {
      if (args.exposure !== 'as-bound') {
        await this.ensureNetworkExposure()
      }
    } catch (error) {
      console.error(
        '[runtime] Network exposure failed while creating a mobile pairing offer:',
        error
      )
      return pairingUnavailable('network_exposure_failed', NETWORK_EXPOSURE_FAILED_GUIDANCE)
    }
    for (const expired of this.deviceRegistry?.listExpiredPairingOffers('mobile') ?? []) {
      this.discardPendingMobilePairingDevice(expired.deviceId)
    }
    return this.createLocalMobilePairingOffer({ ...args, reach: args.reach ?? 'network' })
  }

  private createLocalMobilePairingOffer(
    args: MobilePairingOfferArgs & { reach: RuntimePairingReach }
  ): MobilePairingOffer {
    const registry = this.deviceRegistry
    const pending = registry?.getPendingDevice(
      'mobile',
      args.offerTtlMs,
      [],
      args.createdByDeviceId
    )
    const pendingOffers = registry?.listPendingDevices('mobile', args.createdByDeviceId) ?? []
    const switchingPendingPolicy = hasPendingMobileOfferRequiringRotation(pendingOffers, {
      connectionMode: 'local-only',
      reach: args.reach,
      createdByDeviceId: args.createdByDeviceId
    })
    const direct = this.createPairingOffer({
      ...args,
      rotate: args.rotate || switchingPendingPolicy,
      scope: 'mobile'
    })
    if (!direct.available) {
      return direct
    }
    const createdNewPendingDevice = pending?.deviceId !== direct.deviceId
    if (!this.storeMobilePairingConnectionMode(direct.deviceId, 'local-only')) {
      if (createdNewPendingDevice) {
        this.discardPendingMobilePairingDevice(direct.deviceId)
      }
      return pairingUnavailable('device_registry_unavailable', DEVICE_REGISTRY_UNAVAILABLE_GUIDANCE)
    }
    return { ...direct, connectionMode: 'local-only' }
  }

  private storeMobilePairingConnectionMode(
    deviceId: string,
    connectionMode: MobilePairingConnectionMode
  ): boolean {
    try {
      return this.deviceRegistry?.setMobilePairingConnectionMode(deviceId, connectionMode) ?? false
    } catch (error) {
      console.error('[runtime] Failed to persist the pairing connection mode:', error)
      return false
    }
  }

  discardPendingMobilePairingDevice(deviceId: string): void {
    const device = this.deviceRegistry?.getDevice(deviceId)
    if (!device || device.scope !== 'mobile' || device.lastSeenAt !== 0) {
      return
    }
    try {
      this.deviceRegistry?.removeDevice(deviceId)
    } catch (error) {
      console.error('[runtime] Failed to drop an unused mobile pairing credential:', error)
    }
  }
}
