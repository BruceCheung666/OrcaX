import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { pinnedCodexProviderId } from '../../../../shared/agent-launch/startup/codex-provider-destination'
import type { RuntimeMobileSessionTerminalTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { TerminalWorkspaceLaunchScope } from '../../orchestration/terminal-authority/structured-sessions/runtime-legacy-worker-terminal-recovery-types'
import type {
  MobileTerminalCommand,
  MobileTerminalCommandOptions
} from '../../terminal/launch/mobile-terminal-startup'

export async function restoredPaneAgentStartup(
  tab: Pick<RuntimeMobileSessionTerminalTab, 'launchAgent' | 'codexProviderId'>,
  scope: () => Promise<TerminalWorkspaceLaunchScope>,
  command: (
    workspace: TerminalWorkspaceLaunchScope,
    options: MobileTerminalCommandOptions
  ) => Promise<MobileTerminalCommand>,
  checkRuntime: (workspace: TerminalWorkspaceLaunchScope, agent: TuiAgent) => void
): Promise<MobileTerminalCommand> {
  const agent = tab.launchAgent
  const codexProviderId = pinnedCodexProviderId(agent, tab.codexProviderId)
  if (!agent) {
    return {}
  }
  let workspace
  try {
    workspace = await scope()
    return await command(workspace, { agent, ...(codexProviderId ? { codexProviderId } : {}) })
  } catch (error) {
    if (agent === THIRD_PARTY_CODEX) {
      throw error
    }
    // Other unavailable agents can fall back to a shell unless the runtime needs repair.
    if (workspace) {
      checkRuntime(workspace, agent)
    }
    return {}
  }
}

export function restoredPaneLaunchOptions(
  tab: RuntimeMobileSessionTerminalTab,
  startup: MobileTerminalCommand
) {
  return {
    command: startup.command,
    env: startup.env,
    envToDelete: startup.envToDelete,
    codexProviderId: startup.codexProviderId,
    startupCommandDelivery: startup.startupCommandDelivery,
    launchConfig: startup.launchConfig,
    launchAgent:
      startup.launchAgent ?? (tab.launchAgent === THIRD_PARTY_CODEX ? undefined : tab.launchAgent),
    launchRuntime: startup.launchRuntime
  }
}
