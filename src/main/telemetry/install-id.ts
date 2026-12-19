import type { Store } from '../persistence/loading-store/store'

// Preserve existing local WSL migration cohorts.
export function readInstallId(store: Store): string | undefined {
  return store.getSettings().telemetry?.installId
}
