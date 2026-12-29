import { terminalQuickCommandMatchesHost } from '../../../../src/shared/terminal/quick-commands/terminal-quick-command-project-scope'
import type { ExecutionHostId } from '../../../../src/shared/execution-host/execution-host'
import { THIRD_PARTY_CODEX } from '../../../../src/shared/agent-launch/catalog/agent-destination'
import { isCodexProviderId } from '../../../../src/shared/agent-accounts/codex/codex-providers'
import type { CodexProvidersSettings } from '../../../../src/shared/agent-accounts/codex/codex-providers'
import { mobileTuiAgentLabel } from '../../agents/mobile-tui-agents'
import type { TerminalQuickCommand } from '../../../../src/shared/terminal/quick-commands/terminal-quick-command-types'
import type { AgentStartupShell } from '../../../../src/shared/agent-launch/startup/tui-agent-startup-shell'
import type { TuiAgent } from '../../../../src/shared/agent-launch/catalog/tui-agent'
import {
  flattenTerminalQuickCommandForReportedShell,
  isTerminalAgentQuickCommand,
  supportsTerminalAgentQuickCommand
} from '../../../../src/shared/terminal/quick-commands/terminal-quick-commands'
import { TERMINAL_QUICK_COMMANDS_RUNTIME_CAPABILITY } from '../../../../src/shared/terminal/quick-commands/terminal-quick-command-capabilities'
import { TUI_AGENT_DISPLAY_NAMES as MOBILE_TUI_AGENT_LABELS } from '../../../../src/shared/agent-launch/catalog/tui-agent-display-names'
import { sliceAtCodeUnitLimit } from '../../../../src/shared/text/surrogate-safe-text-slice'
import { translate } from '../../i18n/mobile-i18n'

// Reuse the pure desktop command logic; renderer-only labels and native truncation stay here.

const MAX_QUICK_COMMAND_DISPLAY_PREVIEW_LENGTH = 240

export function supportsMobileQuickCommands(capabilities: readonly string[] | undefined): boolean {
  return capabilities?.includes(TERMINAL_QUICK_COMMANDS_RUNTIME_CAPABILITY) === true
}

export type MobileQuickCommandLaunch = {
  agent?: TuiAgent
  codexProviderId?: string
  options: {
    agentPrompt?: string
    startupCommand?: string
    startupCommandDelivery?: 'shell-ready'
    initialPrompt?: string
    enter?: boolean
    successToast?: string
  }
}

export function buildMobileQuickCommandLaunch(
  command: TerminalQuickCommand,
  executionHostId: ExecutionHostId = 'local',
  hostPlatform?: NodeJS.Platform,
  reportedShellFamily?: AgentStartupShell
): MobileQuickCommandLaunch | null {
  if (isTerminalAgentQuickCommand(command)) {
    if (
      !command.prompt.trim() ||
      (command.agent === THIRD_PARTY_CODEX &&
        (!isCodexProviderId(command.codexProviderId) ||
          !terminalQuickCommandMatchesHost(command, 'local', executionHostId))) ||
      !supportsTerminalAgentQuickCommand(command.agent)
    ) {
      return null
    }
    return {
      agent: command.agent,
      ...(command.codexProviderId ? { codexProviderId: command.codexProviderId } : {}),
      options: { agentPrompt: command.prompt }
    }
  }
  if (!command.command.trim()) {
    return null
  }
  // One shell list, as on desktop: a typed line break would run the lines of an insert-only command.
  const { command: shellCommand } = flattenTerminalQuickCommandForReportedShell(
    command,
    hostPlatform,
    reportedShellFamily
  )
  return command.appendEnter === false
    ? {
        options: {
          initialPrompt: shellCommand,
          enter: false,
          successToast: translate('session.quickCommandLaunch.inserted', '{{label}} inserted', {
            label:
              command.label.trim() ||
              translate('session.quickCommandLaunch.defaultLabel', 'Quick command')
          })
        }
      }
    : {
        // Raw agent-looking commands must not bypass slow native/WSL/SSH startup.
        options: {
          startupCommand: shellCommand,
          startupCommandDelivery: 'shell-ready'
        }
      }
}

export function getQuickCommandAgentLabel(agent: TuiAgent): string {
  return MOBILE_TUI_AGENT_LABELS[agent] ?? agent
}

export function getQuickCommandPreview(
  command: TerminalQuickCommand,
  providerSettings?: CodexProvidersSettings
): string {
  if (isTerminalAgentQuickCommand(command)) {
    return `${mobileTuiAgentLabel(command.agent, command.codexProviderId, providerSettings)}: ${command.prompt}`
  }
  return command.command
}

export function getQuickCommandDisplayPreview(
  command: TerminalQuickCommand,
  providerSettings?: CodexProvidersSettings
): string {
  const preview = getQuickCommandPreview(command, providerSettings)
  if (preview.length <= MAX_QUICK_COMMAND_DISPLAY_PREVIEW_LENGTH) {
    return preview
  }
  // Bound native row layout for long prompts while preserving full bodies for search, editing and launch.
  return `${sliceAtCodeUnitLimit(preview, MAX_QUICK_COMMAND_DISPLAY_PREVIEW_LENGTH - 1)}…`
}
