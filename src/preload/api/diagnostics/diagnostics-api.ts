import type { ResourceViewAdmission } from '../../../shared/diagnostics/resource-view-admission'
import type { PerfNoticeSignals } from '../../../shared/diagnostics/perf-notice-signals'
import type { FrameMainWindowState } from '../../../shared/diagnostics/frame-window-state'
import type { MemorySnapshot, StatsSummary } from '../../../shared/diagnostics/process-stats-types'

export type StatsApi = {
  getSummary: () => Promise<StatsSummary>
}

// Diagnostics IPC payloads; mirror the runtime types in `src/main/observability/{index,bundle}.ts`.
export type DiagnosticsStatusPayload = {
  readonly localFileEnabled: boolean
  readonly traceFilePath: string
  readonly traceFamilySize: number
  readonly disabledReason?: 'orca_diagnostics_disabled' | 'ci'
}

export type MemoryApi = {
  getSnapshot: (admission?: ResourceViewAdmission) => Promise<MemorySnapshot | null>
  readPerfNoticeSignals: () => Promise<PerfNoticeSignals | null>
  countHiddenBrowserPages: (hiddenForMs: number) => Promise<number>
  resourceWindowVisible: () => Promise<boolean>
  onResourceWindowVisibility: (callback: (visible: boolean) => void) => () => void
}

export type DiagnosticsApi = {
  getStatus: () => Promise<DiagnosticsStatusPayload>
  exportBundle: () => Promise<boolean>
  readFrameWindowState: () => Promise<FrameMainWindowState>
}
