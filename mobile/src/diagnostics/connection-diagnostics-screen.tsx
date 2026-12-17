import { useCallback, useState } from 'react'
import { ConnectionDiagnosticsView } from './connection-diagnostics-view'
import { diagnoseConnection } from './connection-diagnostics-analysis'
import type { DiagnosticsDeviceOperations } from './diagnostics-device-operations'
import type {
  ConnectionLogEntry,
  MobileConnectionDiagnosticPath
} from './connection/connection-log-types'
import type { ConnectionState } from '../transport/connection/connection-state'
import { useMobileTranslation } from '../i18n/use-mobile-translation'

export function ConnectionDiagnosticsScreen({
  device,
  host,
  state,
  reconnectAttempts,
  activePath,
  pendingPath,
  entries,
  writeClipboard,
  onBack,
  hosts,
  onSelectHost
}: {
  device: DiagnosticsDeviceOperations | null
  /** Null only when no host is paired; an empty name or endpoint is still a host. */
  host: { id: string; name: string; endpoint: string } | null
  state: ConnectionState
  reconnectAttempts: number
  activePath?: MobileConnectionDiagnosticPath
  pendingPath?: MobileConnectionDiagnosticPath | null
  entries: readonly ConnectionLogEntry[]
  writeClipboard: (report: string) => Promise<unknown>
  onBack: () => void
  hosts?: readonly { id: string; name: string }[]
  onSelectHost?: (hostId: string) => void
}) {
  const t = useMobileTranslation()
  const [copiedScope, setCopiedScope] = useState<{ hostId: string | null } | null>(null)

  const diagnosisArgs = host
    ? { endpoint: host.endpoint, state, activePath, pendingPath, entries }
    : null
  const diagnosis = diagnosisArgs ? diagnoseConnection(diagnosisArgs, t) : null
  const hostId = host?.id ?? null
  const copied = copiedScope !== null && copiedScope.hostId === hostId

  const copyDiagnostics = useCallback(async () => {
    if (!device) {
      return
    }
    await writeClipboard(await device.report())
    setCopiedScope({ hostId })
    setTimeout(
      () => setCopiedScope((current) => (current?.hostId === hostId ? null : current)),
      2000
    )
  }, [device, hostId, writeClipboard])

  return (
    <ConnectionDiagnosticsView
      hasHost={host !== null}
      hostName={host?.name ?? ''}
      state={state}
      reconnectAttempts={reconnectAttempts}
      entries={entries}
      diagnosis={diagnosis}
      copied={copied}
      copyDiagnostics={copyDiagnostics}
      onBack={onBack}
      hosts={hosts}
      selectedHostId={hostId}
      onSelectHost={onSelectHost}
    />
  )
}
