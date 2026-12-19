import type { DeviceEntry } from '../rpc/server/pairing/device-entry'
import type { DeviceRegistry } from '../rpc/server/pairing/device-registry'
import type { OrcaRuntimeService } from '../orca-runtime'
import type { OrcaRuntimeRpcServer } from '../rpc/server/runtime-rpc'
import type { ExecutionHostPushCoverage } from './push-burst-slots'
import { PushGatewayClient } from './push-gateway-client'
import { PushRegisterThrottle } from './push-register-throttle'
import { resolvePushGatewayOrigin } from '../../../shared/network/cloud-service-url'

export type DesktopPushServiceOptions = {
  runtime: OrcaRuntimeService
  runtimeRpc: OrcaRuntimeRpcServer
  gatewayUrl: string
  /** Inject a gateway client for tests. */
  client?: PushGatewayClient
  /** Inject outbox backoff scheduling for tests. */
  scheduleRetry?: (run: () => void, delayMs: number) => void
  /** Inject the per-device registration bucket for tests. */
  registerThrottle?: PushRegisterThrottle
  /** Asks a mirrored session's execution host which of this host's phones it pushes itself. */
  coverage?: ExecutionHostPushCoverage
}

export type PushRegistry = Pick<DeviceRegistry, 'getDevice' | 'listDevices' | 'setPushRegistration'>

function gatewayRegistry(registry: DeviceRegistry, gatewayOrigin: string): PushRegistry {
  // Never forward an older gateway's IDs or notifications to a new server.
  const scoped = (device: DeviceEntry): DeviceEntry =>
    device.pushRegistration && device.pushRegistration.gatewayOrigin !== gatewayOrigin
      ? { ...device, pushRegistration: undefined }
      : device
  return {
    getDevice: (id) => {
      const device = registry.getDevice(id)
      return device && scoped(device)
    },
    listDevices: (options) => registry.listDevices(options).map(scoped),
    setPushRegistration: (id, registration) => {
      if (
        !registration &&
        registry.getDevice(id)?.pushRegistration?.gatewayOrigin !== gatewayOrigin
      ) {
        return false
      }
      return registry.setPushRegistration(id, registration && { ...registration, gatewayOrigin })
    }
  }
}

export function prepareDesktopPush(options: DesktopPushServiceOptions) {
  const origin = resolvePushGatewayOrigin(options.gatewayUrl)
  if (!origin) {
    return null
  }
  const keypair = options.runtimeRpc.getE2EEKeypair()
  const registry = options.runtimeRpc.getDeviceRegistry()
  if (!keypair || !registry) {
    return null
  }
  const abort = new AbortController()
  return {
    ...options,
    gatewayUrl: origin,
    registry: gatewayRegistry(registry, origin),
    abort,
    client:
      options.client ??
      new PushGatewayClient({ gatewayUrl: origin, keypair, signal: abort.signal }),
    registerThrottle: options.registerThrottle ?? new PushRegisterThrottle(),
    scheduleRetry: options.scheduleRetry ?? scheduleRetry
  }
}

function scheduleRetry(run: () => void, delayMs: number): void {
  setTimeout(run, delayMs).unref?.()
}
