/** Chained mobile pairing offers minted on behalf of an already-paired caller (a relayed phone or
 *  a paired desktop). Never widens the listener (STA-2370); revoking the caller revokes the offer. */
import type {
  DelegatedPhoneServerOfferParams,
  DelegatedPhoneServerOfferResult
} from '../../../../../shared/remote-runtime/pairing/delegated-phone-server-offer-contract'
import type {
  PairedDesktopCreateMobileOfferParams,
  PairedDesktopListMobileResult,
  PairedDesktopMobileOfferResult,
  PairedDesktopRevokeMobileResult
} from '../../../../../shared/remote-runtime/pairing/paired-desktop-mobile-offer-contract'
import { isPairedMobileDevice, type DeviceEntry } from './device-entry'
import {
  getDefaultPairingAddress,
  pinnedListenerAddress,
  type DefaultRouteInterfaceLookup
} from './network/pairing-network-interfaces'
import type { RuntimeRpcMobilePairing } from '../runtime-rpc-mobile-pairing'

// Unscanned chained offers expire quickly so a leaked QR stops working on its own.
const DELEGATED_OFFER_TTL_MS = 10 * 60 * 1000

const NO_LAN_ROUTE_GUIDANCE =
  'This server only listens on itself, so your phone can’t reach it on your network. Open this server to your network to pair directly.'

const DESKTOP_NO_LAN_ROUTE_GUIDANCE =
  'This host only listens on itself, so your phone can’t reach it on your local network.'

type ChainedOfferServer = Pick<
  RuntimeRpcMobilePairing,
  | 'createMobilePairingOffer'
  | 'getBoundWebSocketHost'
  | 'getDeviceRegistry'
  | 'discardPendingMobilePairingDevice'
>

export async function createDelegatedPhoneServerOffer(
  server: ChainedOfferServer,
  caller: DeviceEntry,
  _params: DelegatedPhoneServerOfferParams,
  lookup?: DefaultRouteInterfaceLookup
): Promise<DelegatedPhoneServerOfferResult> {
  const offered = await createChainedMobileOffer(
    server,
    caller,
    {
      name: caller.name,
      noLanGuidance: NO_LAN_ROUTE_GUIDANCE,
      revokedGuidance: 'This phone was unpaired.'
    },
    lookup
  )
  if (!offered.available) {
    return { available: false, reason: offered.reason, guidance: offered.guidance }
  }
  return {
    available: true,
    pairingUrl: offered.pairingUrl,
    deviceId: offered.deviceId,
    connectionMode: offered.connectionMode
  }
}

export async function createPairedDesktopMobileOffer(
  server: ChainedOfferServer,
  caller: DeviceEntry,
  params: PairedDesktopCreateMobileOfferParams,
  lookup?: DefaultRouteInterfaceLookup,
  originClientInstanceId?: string
): Promise<PairedDesktopMobileOfferResult> {
  const offered = await createChainedMobileOffer(
    server,
    caller,
    {
      rotate: params.rotate,
      name: `Mobile ${new Date().toLocaleDateString()}`,
      noLanGuidance: DESKTOP_NO_LAN_ROUTE_GUIDANCE,
      revokedGuidance: 'This computer’s pairing was revoked.'
    },
    lookup
  )
  if (offered.available && originClientInstanceId) {
    const registry = server.getDeviceRegistry()
    if (registry?.getDevice(offered.deviceId)?.originClientInstanceId !== originClientInstanceId) {
      registry?.setOriginClientInstance(offered.deviceId, originClientInstanceId)
    }
  }
  return offered
}

async function createChainedMobileOffer(
  server: ChainedOfferServer,
  caller: DeviceEntry,
  options: {
    rotate?: boolean
    name: string
    noLanGuidance: string
    revokedGuidance: string
  },
  lookup?: DefaultRouteInterfaceLookup
): Promise<PairedDesktopMobileOfferResult> {
  // STA-2370: never widen for a chained offer. A direct route only when the listener already answers off this host.
  const bound = server.getBoundWebSocketHost()
  const address =
    bound !== null && pinnedListenerAddress(bound) !== null
      ? await getDefaultPairingAddress(bound, lookup)
      : null
  const offer = {
    address,
    name: options.name,
    rotate: options.rotate,
    offerTtlMs: DELEGATED_OFFER_TTL_MS,
    createdByDeviceId: caller.deviceId,
    // The caller's reach, so this pairing never makes a restart bind every interface.
    reach: caller.pairingReach ?? 'network',
    exposure: 'as-bound'
  } as const
  if (!address || caller.pairingReach === 'relay') {
    return { available: false, reason: 'no_route', guidance: options.noLanGuidance }
  }
  const offered = await server.createMobilePairingOffer({ ...offer, connectionMode: 'local-only' })
  // Revoked while the offer was minted: the cascade already ran and would never reach it.
  if (offered.available && !server.getDeviceRegistry()?.getDevice(caller.deviceId)) {
    server.discardPendingMobilePairingDevice(offered.deviceId)
    return { available: false, reason: 'revoked', guidance: options.revokedGuidance }
  }
  if (!offered.available) {
    return { available: false, reason: offered.reason, guidance: offered.guidance }
  }
  return {
    available: true,
    pairingUrl: offered.pairingUrl,
    deviceId: offered.deviceId,
    connectionMode: offered.connectionMode,
    direct: true,
    offerExpiresAt: offered.offerExpiresAt
  }
}

export function listPairedDesktopMobileDevices(
  devices: readonly DeviceEntry[],
  callerDeviceId: string
): PairedDesktopListMobileResult {
  const byId = new Map(devices.map((device) => [device.deviceId, device]))
  const supersededAnchorIds = buildSupersededMobileAnchorIds(devices)
  return {
    devices: devices
      .filter((device) =>
        isPairedDesktopOwnedMobile(device, callerDeviceId, byId, supersededAnchorIds)
      )
      .sort((a, b) => b.pairedAt - a.pairedAt)
      .map(({ deviceId, name, pairedAt, lastSeenAt }) => ({
        deviceId,
        name,
        pairedAt,
        lastSeenAt: lastSeenAt > 0 ? lastSeenAt : null
      }))
  }
}

export function revokePairedDesktopMobileDevice(
  devices: readonly DeviceEntry[],
  callerDeviceId: string,
  deviceId: string,
  revoke: (device: DeviceEntry) => boolean
): PairedDesktopRevokeMobileResult {
  const byId = new Map(devices.map((device) => [device.deviceId, device]))
  const candidate = byId.get(deviceId)
  if (
    !candidate ||
    !isPairedDesktopOwnedMobile(
      candidate,
      callerDeviceId,
      byId,
      buildSupersededMobileAnchorIds(devices)
    )
  ) {
    return { status: 'not_found' }
  }
  return { status: revoke(candidate) ? 'revoked' : 'cleanup_failed' }
}

function buildSupersededMobileAnchorIds(devices: readonly DeviceEntry[]): ReadonlySet<string> {
  const superseded = new Set<string>()
  for (const candidate of devices) {
    if (
      candidate.scope === 'mobile' &&
      candidate.credentialKind === 'device-key' &&
      candidate.ephemeral !== true &&
      candidate.forkedFrom !== undefined
    ) {
      superseded.add(candidate.forkedFrom)
    }
  }
  return superseded
}

function isPairedDesktopOwnedMobile(
  device: DeviceEntry,
  callerDeviceId: string,
  byId: ReadonlyMap<string, DeviceEntry>,
  supersededAnchorIds: ReadonlySet<string>
): boolean {
  if (!isPairedMobileDevice(device)) {
    return false
  }
  const owned =
    device.createdByDeviceId === callerDeviceId ||
    (device.forkedFrom !== undefined &&
      byId.get(device.forkedFrom)?.createdByDeviceId === callerDeviceId)
  if (!owned) {
    return false
  }
  return !(device.credentialKind === undefined && supersededAnchorIds.has(device.deviceId))
}
