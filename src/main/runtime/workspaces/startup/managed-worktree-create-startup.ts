import { isCodexProviderId } from '#shared/agent-accounts/codex/codex-providers'
import { CodexProviderTerminalError } from '#shared/agent-launch/startup/codex-provider-terminal-errors'
import { applyRemoteViewerLaunchEnv } from '../../terminal/launch/remote-viewer-launch-env'
import type { RuntimeManagedWorktreeCreateArgs } from '../creation/runtime-managed-worktree-create-types'
import { isTuiAgentEnabled } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import {
  refreshGitBashForConfiguredShell,
  type SetupGitBashProbe
} from '../../../pty/shell-startup/git-bash'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import {
  type buildWorktreeStartupForDraft,
  resolveWorktreeCreateAgentStartup
} from './runtime-worktree-agent-startup'

type StartupBuilders = {
  agent: Parameters<typeof resolveWorktreeCreateAgentStartup>[1]
  draft: (
    draft: string,
    requestedAgent?: TuiAgent,
    launchSource?: string,
    inputs?: Pick<
      RuntimeManagedWorktreeCreateArgs,
      | 'codexProviderId'
      | 'createdWithAgent'
      | 'startupAgentArgs'
      | 'startupSessionOptions'
      | 'startupLaunchPreferences'
    >
  ) => ReturnType<typeof buildWorktreeStartupForDraft>
}

/** What the new workspace's first terminal launches, refusing a disabled agent. */
export async function resolveManagedWorktreeCreateStartup(
  args: Omit<RuntimeManagedWorktreeCreateArgs, 'repoSelector' | 'name'>,
  settings: Partial<Pick<GlobalSettings, 'disabledTuiAgents' | 'terminalWindowsShell'>>,
  build: StartupBuilders,
  sharedGitBashProbe?: SetupGitBashProbe
) {
  const { disabledTuiAgents } = settings
  // A caller's own startup command is already quoted for the shell it last knew about.
  const gitBashProbe = args.startup
    ? undefined
    : (sharedGitBashProbe ??
      (await refreshGitBashForConfiguredShell(settings.terminalWindowsShell)))
  const requestedAgent = args.startupAgent ?? args.createdWithAgent
  const destination = args.startupDraftAgent ?? requestedAgent ?? args.startup?.launchAgent
  const bindings = [
    args.codexProviderId,
    args.startup?.codexProviderId,
    args.startup?.launchConfig?.codexProviderId
  ].filter((id) => id !== undefined)
  if (bindings.length && destination !== 'codex-third-party') {
    throw new CodexProviderTerminalError('unexpectedBinding')
  }
  if (destination === 'codex-third-party') {
    if (!isTuiAgentEnabled(destination, disabledTuiAgents)) {
      throw new Error('Third-party Codex is disabled on this host.')
    }
    if (
      args.startupAccountEnv ||
      (requestedAgent !== undefined && requestedAgent !== destination) ||
      (args.startupDraftPaste && args.startupDraftPaste.agent !== destination) ||
      new Set(bindings).size > 1 ||
      (args.startup && !isCodexProviderId(bindings[0])) ||
      (args.startup?.launchAgent && args.startup.launchAgent !== destination)
    ) {
      throw new CodexProviderTerminalError('bindingMismatch')
    }
  }
  const requestedAgentEnabled =
    requestedAgent !== undefined ? isTuiAgentEnabled(requestedAgent, disabledTuiAgents) : false
  if ((args.startup || args.startupAgent) && requestedAgent && !requestedAgentEnabled) {
    throw new Error('Selected agent is disabled. Choose an enabled agent before creating.')
  }
  if (
    args.startup &&
    args.startupDraftPaste &&
    !isTuiAgentEnabled(args.startupDraftPaste.agent, disabledTuiAgents)
  ) {
    throw new Error('Selected agent is disabled. Choose an enabled agent before creating.')
  }
  const agentStartup = args.startupDraft
    ? null
    : await resolveWorktreeCreateAgentStartup(args, build.agent)
  const draftStartup =
    !args.startup && !agentStartup && args.startupDraft
      ? await build.draft(
          args.startupDraft,
          args.startupDraftAgent ?? requestedAgent,
          args.startupLaunchSource,
          args
        )
      : null
  const resolvedStartupBase = args.startup ?? agentStartup?.startup ?? draftStartup?.startup
  const resolvedStartup =
    !args.startup && draftStartup && args.startupAccountEnv
      ? {
          ...draftStartup.startup,
          env: { ...draftStartup.startup.env, ...args.startupAccountEnv }
        }
      : resolvedStartupBase
  const boundStartup =
    resolvedStartup && args.startup && bindings[0]
      ? { ...resolvedStartup, codexProviderId: bindings[0] }
      : resolvedStartup
  const effectiveStartup = boundStartup
    ? applyRemoteViewerLaunchEnv(
        boundStartup,
        args.terminalImageViewerSupported,
        boundStartup.launchAgent ??
          args.startupAgent ??
          args.createdWithAgent ??
          agentStartup?.agent ??
          draftStartup?.agent
      )
    : undefined
  const effectiveStartupFollowup = agentStartup?.followup
  const startupLaunchRuntime = args.startup
    ? undefined
    : (agentStartup ?? draftStartup)?.launchRuntime
  const effectiveCreatedWithAgent = args.startup
    ? (args.createdWithAgent ?? (destination === 'codex-third-party' ? destination : undefined))
    : (agentStartup?.agent ??
      draftStartup?.agent ??
      (requestedAgentEnabled ? requestedAgent : undefined))
  const effectiveDraftPaste = args.startupDraftPaste ?? draftStartup?.draftPaste
  return {
    effectiveStartup,
    effectiveStartupFollowup,
    startupLaunchRuntime,
    effectiveCreatedWithAgent,
    effectiveDraftPaste,
    gitBashProbe
  }
}
