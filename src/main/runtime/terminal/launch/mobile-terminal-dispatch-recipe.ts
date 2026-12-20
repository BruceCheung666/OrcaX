import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { SleepingAgentLaunchConfig } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { OwnedMobileTerminalCreateOptions } from './mobile-terminal-create'
import type { RuntimePtyWorktreeRecord } from '../records/runtime-terminal-state-records'
import { copySleepingAgentLaunchConfig } from './runtime-agent-launch-resolution'

export type MobileDispatchRecipe = {
  launchConfig?: SleepingAgentLaunchConfig
  launchAgent?: TuiAgent
  codexProviderId?: string
  connectionId: string | null
  recordedAt: number
}

export function verifyMobileDispatchRecipe(
  pty: RuntimePtyWorktreeRecord,
  opts: OwnedMobileTerminalCreateOptions,
  connectionId: string | null,
  dispatchedRecipe: MobileDispatchRecipe | undefined
): void {
  if (pty.launchAgent && opts.launchAgent && pty.launchAgent !== opts.launchAgent) {
    throw new Error('terminal_create_identity_conflict')
  }
  const recipe =
    dispatchedRecipe &&
    dispatchedRecipe.codexProviderId === pty.codexProviderId &&
    dispatchedRecipe.connectionId === connectionId &&
    (!pty.launchAgent || pty.launchAgent === dispatchedRecipe.launchAgent)
      ? dispatchedRecipe
      : null
  if (opts.launchConfig && !pty.launchConfig && !recipe?.launchConfig) {
    // Missing original dispatch evidence cannot authorize a retry's captured recipe.
    throw new Error('runtime_unavailable')
  }
  if (recipe) {
    pty.launchAgent ??= recipe.launchAgent ?? null
    // A finished launch's recipe must not return to the shell left behind.
    if (!pty.launchConfig && recipe.launchConfig && pty.launchEvidence?.kind !== 'gone') {
      pty.launchConfig = copySleepingAgentLaunchConfig(recipe.launchConfig)
    }
  }
}
