import type { IsolatedPluginMcp } from '../../../mcp-servers/terminal/isolated-plugin-mcp'
import type { PtyCellSize } from '#shared/terminal/pty/pty-cell-size'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import type { PtySpawnOptions } from '../../../providers/pty/provider-contract'
import type { CodexAccountSelectionTarget } from '#shared/agent-accounts/codex/codex-selection-lane'
import type { PtySpawnIpcArgs } from './spawn-types'
import type { applyAgentWorkspaceTrustToSpawn } from '../../../agent-launch/trust/agent-workspace-trust-spawn'

type TrustInput = Parameters<typeof applyAgentWorkspaceTrustToSpawn>[0]

export type PtySpawnLaunchOptionsInput = {
  pluginMcp?: IsolatedPluginMcp
  args: {
    cols: number
    rows: number
    cell?: PtyCellSize
    launchAgent?: unknown
    codexProviderId?: string
    command?: string
    commandDelivery?: PtySpawnOptions['commandDelivery']
    startupCommandDelivery?: PtySpawnOptions['startupCommandDelivery']
    worktreeId?: string
    trustWorktreeId?: string
    tabId?: unknown
    connectionId?: string | null
    shellOverride?: string
    telemetry?: { agent_kind?: unknown }
    launchConfig?: PtySpawnIpcArgs['launchConfig']
    resumeOrigin?: PtySpawnIpcArgs['resumeOrigin']
    resumeProviderSession?: PtySpawnIpcArgs['resumeProviderSession']
  }
  env: Record<string, string> | undefined
  /** Mutated: OpenCode prep may add the keys its launch must drop. */
  envToDelete: string[]
  launchCommand: string | undefined
  cwd: string | undefined
  /** Window only: the renderer validated cwd; a daemon re-validates it in its own process. */
  prevalidatedCwd?: string
  isDaemonHostSpawn: boolean
  preAdoptedStablePane: boolean
  isNewSession: boolean
  codexRuntime: CodexAccountSelectionTarget['runtime']
  expectedWslDistro: string | null
  requestedAgentTeamsPath: string | undefined
  selectedCodexHomePath: string | null
  shellOverride: string | undefined
  gitBashAvailable?: boolean
  paneKey: string | null | undefined
  sessionId: string | undefined
  /** Each lane's own admission rule for which caller intents reach the provider. */
  spawnIntent: PtySpawnOptions['spawnIntent']
  /** Host history is sampled before preparation; otherwise read it after OpenCode preparation. */
  historyIsolationEnabled?: boolean
  headlessHost?: boolean
  getSettings?: () => GlobalSettings | undefined
  store: TrustInput['store']
  claudeAuth: TrustInput['claudeAuth']
}
