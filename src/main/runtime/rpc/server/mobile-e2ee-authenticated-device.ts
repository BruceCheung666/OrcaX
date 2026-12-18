import type { DevicePrincipal } from './pairing/device-principal'
import type { TeammateViewAuth } from '../../../../shared/remote-runtime/pairing/teammate-view-auth'
import type { DeviceEntry } from './pairing/device-entry'

export type E2EEAuthenticatedDevice = DevicePrincipal & {
  pairingReach?: DeviceEntry['pairingReach']
  // Absent for a keyed row, which never presented a bearer.
  deviceToken?: string
  // Reject old socket metadata at dispatch, even if a caller skipped E2EE validation.
  botShare?: { botId: string; accountId: string }
  teammateView?: TeammateViewAuth
  // A phone paired through another computer: it never names a teammate's workspace.
  parentDeviceId?: string
}
