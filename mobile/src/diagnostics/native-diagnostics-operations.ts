import { Platform } from 'react-native'
import Constants from 'expo-constants'
import type { HostProfile } from '../host-catalog/host-profile'
import type { RpcClientContextValue } from '../transport/connection/rpc-client-context-contract'
import { connectionLogStore } from './connection/persisted-connection-log-store'
import {
  readConnectionDiagnosticsSnapshot,
  readHydratedConnectionLog
} from './connection-diagnostics-screen-data'
import {
  buildConnectionDiagnosticsReport,
  formatConnectionLogHistory
} from './connection-diagnostics-report'
import { NATIVE_APP_LOG_ID } from './native-render-log'
import type { DiagnosticsDeviceOperations } from './diagnostics-device-operations'
import { BRIDGE_PROTOCOL_VERSION } from '../mobile-web-shell/bridge/protocol/bridge-frame-fields'
export function createNativeDiagnosticsOperations(
  host: Pick<HostProfile, 'id' | 'name' | 'endpoint'> | null,
  context: Pick<
    RpcClientContextValue,
    'getState' | 'getReconnectAttempt' | 'getLastConnectedAt' | 'getActivePath' | 'getPendingPath'
  >,
  liveDesktopAppVersion?: string | null,
  logs = connectionLogStore
): DiagnosticsDeviceOperations {
  const versionConnectedAt =
    host && context.getState(host.id) === 'connected' ? context.getLastConnectedAt(host.id) : null
  return {
    async report() {
      const appVersion = Constants.expoConfig?.version ?? 'unknown'
      const platform = `${Platform.OS} ${Platform.Version ?? ''}`.trim()
      const appEntries = await readHydratedConnectionLog(logs, NATIVE_APP_LOG_ID)
      if (!host) {
        return `OrcaX Mobile connection diagnostics\nApp: OrcaX Mobile ${appVersion} · ${platform}\nNo paired hosts.\n\n${formatConnectionLogHistory(appEntries)}`
      }
      const snapshot = await readConnectionDiagnosticsSnapshot(context, logs, host.id)
      return buildConnectionDiagnosticsReport({
        hostName: host.name,
        endpoint: host.endpoint,
        state: snapshot.state,
        reconnectAttempts: snapshot.reconnectAttempts,
        lastConnectedAt: snapshot.lastConnectedAt,
        platform,
        appVersion,
        desktopAppVersion:
          versionConnectedAt !== null && snapshot.lastConnectedAt === versionConnectedAt
            ? liveDesktopAppVersion
            : null,
        entries: [...snapshot.entries, ...appEntries].sort((a, b) => a.ts - b.ts),
        activePath: snapshot.activePath,
        pendingPath: snapshot.pendingPath,
        bridgeProtocolVersion: BRIDGE_PROTOCOL_VERSION
      })
    }
  }
}
