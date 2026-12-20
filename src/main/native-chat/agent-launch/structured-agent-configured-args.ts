import { THIRD_PARTY_CODEX } from '../../../shared/agent-launch/catalog/agent-destination'
import { parseCodexProviderCommand } from '../../../shared/agent-launch/startup/codex-provider-command'
import { projectAgentLaunchProfile } from '../../../shared/agent-launch/choices/agent-launch-profile'
import { isTuiAgent } from '../../../shared/agent-launch/catalog/tui-agent-config'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  resolveTuiAgentLaunchArgs,
  type AgentLaunchProfileSettings
} from '../../../shared/agent-launch/choices/tui-agent-launch-defaults'
import { tokenizeStartupCommand } from '../../../shared/agent-launch/startup/tui-agent-startup-shell'
import { resolveLocalWindowsAgentStartupShell } from '../../../shared/shell/launch/windows-terminal-shell'
import { resolveCachedWindowsTerminalShell } from '../../pty/shell-startup/git-bash'

/** Match terminal argument grouping before filtering provider-owned flags. */
export function structuredAgentConfiguredArgs(
  agent: string,
  settings: AgentLaunchProfileSettings & Partial<Pick<GlobalSettings, 'terminalWindowsShell'>>,
  platform: NodeJS.Platform = process.platform
): string[] {
  const shell =
    resolveLocalWindowsAgentStartupShell({
      platform,
      isRemote: false,
      terminalWindowsShell: resolveCachedWindowsTerminalShell(
        settings.terminalWindowsShell,
        platform
      )
    }) ?? 'posix'
  const args = isTuiAgent(agent)
    ? projectAgentLaunchProfile(
        agent,
        { ...settings, agentLaunchChoices: undefined },
        { target: 'structured', shell }
      ).args
    : resolveTuiAgentLaunchArgs(agent, settings)
  if (agent === THIRD_PARTY_CODEX) {
    return parseCodexProviderCommand(`codex ${args}`, shell).args
  }
  const parsed = tokenizeStartupCommand(args, shell)
  if (!parsed.ok) {
    throw new Error(`${agent} Arguments are invalid: ${parsed.error}`)
  }
  return parsed.tokens
}
