import { toAuthenticatedDevice } from '../server/pairing/device-principal'
import type { E2EEAuthenticatedDevice } from '../server/mobile-e2ee-authenticated-device'
import type { DeviceKeyResolution } from './e2ee/mobile-e2ee-auth-validation'
import type { DeviceRegistry } from '../server/pairing/device-registry'

export function createMobileDeviceAuthResolvers(registry: DeviceRegistry): {
  resolveAuthenticatedDevice: (token: string) => E2EEAuthenticatedDevice | null
  resolveAuthenticatedDeviceKey: (deviceId: string) => DeviceKeyResolution<E2EEAuthenticatedDevice>
} {
  return {
    resolveAuthenticatedDevice: (token) => {
      const device = registry.validateToken(token)
      if (!device) {
        return null
      }
      return toAuthenticatedDevice(device, token)
    },
    resolveAuthenticatedDeviceKey: (deviceId) => {
      const lookup = registry.lookupDeviceKey(deviceId)
      if (lookup.kind !== 'found') {
        return lookup
      }
      return {
        kind: 'found',
        device: toAuthenticatedDevice(lookup.device),
        devicePublicKeyB64: lookup.device.devicePublicKeyB64
      }
    }
  }
}
