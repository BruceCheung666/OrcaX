import type { GlobalSettings } from '../../settings/global-settings-types'
import {
  codexProfileArgs,
  selectedCodexModel,
  CODEX_PROFILE_ENV,
  CODEX_PROFILE_OPTION,
  isCodexProfileId
} from '../../agent-accounts/codex/codex-profiles'
import type { SessionOptionValue } from '../../native-chat/input/native-chat-session-options'
import type { TuiAgent } from '../catalog/tui-agent'
import {
  agentLaunchPermissionSettings,
  resolveTuiAgentLaunchEnv
} from '../choices/tui-agent-launch-defaults'
import { resolveStartupShell, type AgentStartupShell } from './tui-agent-startup-shell'
import { terminalSessionOptionInputs } from './tui-agent-launch-command'
import { resolveLocalWindowsAgentStartupShell } from '../../shell/launch/windows-terminal-shell'

/** The settings slice a launch reads; hosts pass their whole `GlobalSettings` row. */
export type AgentStartupSettings = Partial<
  Pick<
    GlobalSettings,
    | 'codexProfiles'
    | 'agentCmdOverrides'
    | 'agentDefaultArgs'
    | 'agentLaunchChoices'
    | 'agentDefaultEnv'
    | 'agentPermissionDefault'
    | 'agentPermissionOverrides'
    | 'terminalWindowsShell'
  >
>

/** Exactly the `buildAgentStartupPlan` / `buildAgentDraftLaunchPlan` inputs that settings decide. */
export type AgentStartupPlanInputs = {
  agent: TuiAgent
  cmdOverrides: Partial<Record<TuiAgent, string>>
  agentArgs: string | null
  agentEnv: Record<string, string>
  platform: NodeJS.Platform
  shell: AgentStartupShell | undefined
  isRemote: boolean
  sessionOptions?: Record<string, SessionOptionValue>
  sessionOptionsOverrideAgentArgs: boolean
  suppressStartupUpdatePrompt?: boolean
}

/** Share settings-to-launch mapping so hosts cannot omit precedence flags and let configured args override explicit model picks. Keep host, actual PTY shell and launch overrides as parameters. */
export function resolveAgentStartupPlanInputs(args: {
  agent: TuiAgent
  settings: AgentStartupSettings
  platform: NodeJS.Platform
  isRemote: boolean
  /** Replaces the configured default args for this launch; `null` is "no arguments". */
  agentArgs?: string | null
  /** An automation's saved extras, merged over the resolved args; invalid extras throw. */
  extraAgentArgs?: string
  /** Pass the actual PTY shell; omission is valid only when the Settings shell is what the PTY receives. */
  shell: AgentStartupShell | undefined
  sessionOptions?: Readonly<Record<string, SessionOptionValue>> | undefined
  sessionOptionsYieldToAgentArgs?: boolean
  /** Orca types into this launch after start (worker, automation, handoff), not a user. */
  suppressStartupUpdatePrompt?: boolean
}): AgentStartupPlanInputs {
  const { agent, platform, isRemote, sessionOptions } = args
  const profileId = sessionOptions?.[CODEX_PROFILE_OPTION]
  if (profileId !== undefined && (!isCodexProfileId(profileId) || agent !== 'codex' || isRemote)) {
    throw new Error('Cannot use this Codex profile on this host.')
  }
  const profile = profileId
    ? args.settings.codexProfiles?.find((entry) => entry.id === profileId)
    : undefined
  if (profileId && !profile) {
    throw new Error('This Codex profile is no longer available on the execution host.')
  }
  // Official command overrides, model picks and environment may redirect the provider.
  const settings = agentLaunchPermissionSettings<AgentStartupSettings>(
    agent,
    profileId
      ? {
          agentPermissionDefault: args.settings.agentPermissionDefault,
          agentPermissionOverrides: args.settings.agentPermissionOverrides,
          terminalWindowsShell: args.settings.terminalWindowsShell
        }
      : args.settings,
    sessionOptions
  )
  const shell =
    args.shell ??
    resolveLocalWindowsAgentStartupShell({
      platform,
      isRemote,
      terminalWindowsShell: settings.terminalWindowsShell
    })
  const options = terminalSessionOptionInputs({
    agent,
    settings,
    agentArgs: profileId ? undefined : args.agentArgs,
    sessionOptions: profile
      ? {
          model: selectedCodexModel(profile, sessionOptions?.model),
          ...(typeof sessionOptions?.serviceTier === 'string'
            ? { serviceTier: sessionOptions.serviceTier }
            : {}),
          ...(typeof sessionOptions?.effort === 'string' ? { effort: sessionOptions.effort } : {})
        }
      : sessionOptions,
    yieldToAgentArgs: args.sessionOptionsYieldToAgentArgs,
    command: settings.agentCmdOverrides?.[agent],
    extraAgentArgs: profileId ? undefined : args.extraAgentArgs,
    shell: resolveStartupShell(platform, shell)
  })
  if (profileId) {
    options.agentArgs = [...codexProfileArgs(profileId, profile), options.agentArgs]
      .filter(Boolean)
      .join(' ')
  }
  return {
    agent,
    cmdOverrides: settings.agentCmdOverrides ?? {},
    agentArgs: options.agentArgs ?? null,
    agentEnv: profileId
      ? { [CODEX_PROFILE_ENV]: profileId }
      : resolveTuiAgentLaunchEnv(agent, settings, platform),
    platform,
    shell,
    isRemote,
    sessionOptionsOverrideAgentArgs: false,
    ...options,
    ...(args.suppressStartupUpdatePrompt ? { suppressStartupUpdatePrompt: true } : {})
  }
}
