import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import { mainProcessState as state } from '../main-process-state'
import { errorMessage } from '../../../shared/errors/error-message'

// Push authenticates by host keypair, so accountless hosts must register phones too; shared startup state supplies the runtime in both modes.
export function startDesktopPushService(runtimeRpc: OrcaRuntimeRpcServer): void {
  const runtime: OrcaRuntimeService | null = state.core.runtime
  const store = state.store
  if (!runtime || !store) {
    console.warn('[push] Background push startup skipped: runtime not started')
    return
  }
  void Promise.all([
    import('../../runtime/push/watch-desktop-push-service'),
    import('../../notifications/execution-host-push-coverage')
  ])
    .then(([{ watchDesktopPushService }, { executionHostPushCoverage }]) => {
      if (state.isQuitting || state.core.runtime !== runtime) {
        return
      }
      state.core.stopDesktopPush = watchDesktopPushService(store, {
        runtime,
        runtimeRpc,
        coverage: executionHostPushCoverage
      })
    })
    .catch((error) => {
      console.warn('[push] Background push startup unavailable:', errorMessage(error))
    })
}
