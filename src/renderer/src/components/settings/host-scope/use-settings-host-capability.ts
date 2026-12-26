import type { RuntimeCapability } from '../../../../../shared/remote-runtime/protocol/protocol-version'
import { useCallback, useEffect, useState } from 'react'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { isConnectedRuntimeHostState } from '../../../../../shared/remote-runtime/host-status/runtime-host-connection-state'
import {
  ensureLocalRuntimeCapabilities,
  readLocalRuntimeCapabilitiesOrUnknown
} from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { useRuntimeHostStatusViewSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'

export type SettingsHostCapabilityStatus = 'checking' | 'supported' | 'unsupported' | 'unreachable'

function readLocalCapabilityStatus(capability: RuntimeCapability): SettingsHostCapabilityStatus {
  const capabilities = readLocalRuntimeCapabilitiesOrUnknown()
  if (capabilities === null) {
    return 'checking'
  }
  return capabilities.includes(capability) ? 'supported' : 'unsupported'
}

export function useSettingsHostCapability(
  target: RuntimeClientTarget | null,
  capability: RuntimeCapability
): {
  status: SettingsHostCapabilityStatus
  retry: () => void
} {
  const environmentId = target?.kind === 'environment' ? target.environmentId : null
  const key = target ? JSON.stringify([capability, environmentId]) : null
  const [retryState, setRetryState] = useState<{ key: string | null; count: number }>({
    key,
    count: 0
  })
  const [contact, setContact] = useState(0)
  const retryCount = retryState.key === key ? retryState.count : 0
  const [probe, setProbe] = useState<{
    key: string | null
    retryCount: number
    status: SettingsHostCapabilityStatus
  }>(() => ({
    key: target?.kind === 'local' ? key : null,
    retryCount: 0,
    status: target?.kind === 'local' ? readLocalCapabilityStatus(capability) : 'checking'
  }))

  const remoteConnected = useRuntimeHostStatusViewSelector(environmentId, (entry) =>
    environmentId ? isConnectedRuntimeHostState(runtimeHostConnectionStateForEntry(entry)) : true
  )
  const remoteVerification = useRuntimeHostStatusViewSelector(
    environmentId,
    (entry) => entry?.snapshot?.verification ?? null
  )

  useEffect(() => {
    if (environmentId === null) {
      return
    }
    return subscribeRuntimeHostContactRegained(environmentId, () => setContact((n) => n + 1))
  }, [environmentId])

  useEffect(() => {
    if (key === null) {
      return
    }
    let cancelled = false
    const run = async (): Promise<SettingsHostCapabilityStatus> => {
      if (environmentId === null) {
        const capabilities = await ensureLocalRuntimeCapabilities()
        if (capabilities === null) {
          return 'unreachable'
        }
        return capabilities.includes(capability) ? 'supported' : 'unsupported'
      }
      const supported = await runtimeEnvironmentSupportsCapability(environmentId, capability)
      return supported ? 'supported' : 'unsupported'
    }
    void run()
      .catch((): SettingsHostCapabilityStatus => 'unreachable')
      .then((status) => {
        if (!cancelled) {
          setProbe((prev) => {
            // Keep an already-supported host mounted across transient reconnect/disconnect probe failures.
            if (
              status === 'unreachable' &&
              prev.key === key &&
              prev.retryCount === retryCount &&
              prev.status === 'supported'
            ) {
              return prev
            }
            if (prev.key === key && prev.retryCount === retryCount && prev.status === status) {
              return prev
            }
            return { key, retryCount, status }
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [capability, contact, environmentId, key, remoteConnected, retryCount])

  const retry = useCallback(() => {
    setRetryState((prev) => ({
      key,
      count: prev.key === key ? prev.count + 1 : 1
    }))
  }, [key])

  if (key === null) {
    return { status: 'unsupported', retry }
  }
  if (probe.key === key && probe.retryCount === retryCount) {
    return { status: probe.status, retry }
  }
  if (environmentId === null) {
    return { status: readLocalCapabilityStatus(capability), retry }
  }
  if (
    retryCount === 0 &&
    !remoteConnected &&
    (remoteVerification === 'unavailable' || remoteVerification === 'blocked')
  ) {
    return { status: 'unreachable', retry }
  }
  return { status: 'checking', retry }
}
