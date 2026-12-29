import type { ProfilePreferences } from '../../persistence/loading-store/profile-preferences/profile-preferences'
import { watchDesktopPushService } from '../../runtime/push/watch-desktop-push-service'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'

/** Phones register push tokens with this host; the service stops when orcad quits. */
export function startOrcadDesktopPushService(
  runtime: OrcaRuntimeService,
  runtimeRpc: OrcaRuntimeRpcServer,
  store: Pick<ProfilePreferences, 'getSettings' | 'onSettingsChanged'>
): () => void {
  return watchDesktopPushService(store, { runtime, runtimeRpc })
}
