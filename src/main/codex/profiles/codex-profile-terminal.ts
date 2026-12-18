import {
  CODEX_PROFILE_ENV,
  codexProfileProvider,
  codexProfileArgs,
  isLinkedCodexProfileId,
  selectedCodexModel,
  type CodexProfile,
  isCodexProfileId
} from '../../../shared/agent-accounts/codex/codex-profiles'
import {
  AGENT_PERMISSION_CHOICES,
  agentPermissionArgs
} from '../../../shared/agent-launch/permissions/tui-agent-permission-choice'
import { tokenizeStartupCommand } from '../../../shared/agent-launch/startup/tui-agent-startup-shell'
import type { SleepingAgentLaunchConfig } from '../../../shared/agent-session/lifecycle/agent-session-resume'
import { isAgentStatusHooksEnabledForAgent } from '../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { PtySpawnOptions } from '../../providers/pty/provider-contract'
import {
  assertCodexProfileCurrent,
  CODEX_PROFILE_DIRECTORY,
  codexProfileHome,
  codexProfileIdForHome,
  codexProfileTranscriptId,
  requireCodexProfile
} from './codex-profile-home'
import {
  codexProfileEnvironment,
  codexProfileEnvDeletions,
  codexProfileSecret,
  prepareCodexProfileHome,
  verifyCodexProfileHome
} from './codex-profile-launch'

type GetSettings = (() => GlobalSettings | undefined) | undefined

export function terminalCodexProfileId(args: {
  launchAgent?: string
  env?: NodeJS.ProcessEnv
  launchConfig?: SleepingAgentLaunchConfig
  resumeProviderSession?: { transcriptPath?: string }
}): string | undefined {
  const requested = args.env?.[CODEX_PROFILE_ENV]
  const recorded = args.launchConfig?.agentEnv[CODEX_PROFILE_ENV]
  const id = recorded ?? requested
  const transcript =
    args.launchAgent === 'codex' ? args.resumeProviderSession?.transcriptPath : undefined
  if (id === undefined) {
    if (
      (transcript && codexProfileTranscriptId(transcript)) ||
      transcript?.split(/[\\/]/).includes(CODEX_PROFILE_DIRECTORY) ||
      (args.launchAgent === 'codex' &&
        (args.launchConfig?.agentArgs.includes('model_provider=orcax_relay_') ||
          args.launchConfig?.agentArgs.includes('ORCAX_CODEX_RELAY_')))
    ) {
      throw new Error('Cannot resume a Codex profile without its saved identity.')
    }
    return undefined
  }
  if (
    args.launchAgent !== 'codex' ||
    !isCodexProfileId(id) ||
    (requested !== undefined && requested !== id)
  ) {
    throw new Error('Invalid Codex profile binding.')
  }
  if (
    args.launchConfig &&
    !isLinkedCodexProfileId(id) &&
    !args.launchConfig.agentArgs.includes(`model_provider=${codexProfileProvider(id)}`)
  ) {
    throw new Error('The saved Codex command does not match this profile.')
  }
  const command = args.launchConfig?.agentCommand
  if (command && command.trim() !== `codex ${args.launchConfig?.agentArgs.trim()}`) {
    throw new Error('Cannot override the program for a named Codex profile.')
  }
  if (transcript && codexProfileTranscriptId(transcript) !== id) {
    throw new Error('The requested Codex session belongs to a different profile.')
  }
  return id
}

export function validateCodexProfileArgs(profile: CodexProfile, agentArgs?: string): void {
  // These generated values have no shell metacharacters. Parse both single and double quoted flags.
  const args = tokenizeStartupCommand(agentArgs ?? '', 'posix')
  if (!args.ok) {
    throw new Error('Invalid saved Codex launch arguments.')
  }
  const tokens = args.tokens
  const required = profile.linked
    ? codexProfileArgs(profile.id, profile)
    : ['-c', `model_provider=${codexProfileProvider(profile.id)}`]
  const start = tokens.findIndex((_, i) => required.every((flag, j) => tokens[i + j] === flag))
  if (start === -1) {
    throw new Error('The saved Codex command does not match this directory.')
  }
  // A second -c or --profile can redirect the key even if the original flags are present.
  const rest = tokens.toSpliced(start, required.length)
  for (const choice of AGENT_PERMISSION_CHOICES) {
    const flags = agentPermissionArgs('codex', choice)
    if (!flags) {
      continue
    }
    const words = flags.split(' ')
    const index = rest.findIndex((_, i) => words.every((word, j) => rest[i + j] === word))
    if (index !== -1) {
      rest.splice(index, words.length)
      break
    }
  }
  const models: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i]
    if (token === '-m' || token === '--model') {
      models.push(rest[++i] ?? '')
    } else if (token.startsWith('--model=')) {
      models.push(token.slice(8))
    } else if (token === '-c') {
      const config = rest[++i] ?? ''
      if (
        !/^(?:model_reasoning_effort=[a-z0-9_-]+|cli_auth_credentials_store=file|forced_login_method=api)$/.test(
          config
        )
      ) {
        throw new Error('Unexpected configuration in the saved Codex command.')
      }
    } else {
      throw new Error('Unexpected option in the saved Codex command.')
    }
  }
  if (models.length > 1 || ((profile.linked || profile.models?.length) && models.length === 0)) {
    throw new Error('Cannot determine the saved Codex model.')
  }
  selectedCodexModel(profile, models[0])
}

export async function checkCodexProfileBeforeStop(
  id: string,
  getSettings: GetSettings,
  agentArgs?: string
): Promise<void> {
  const profile = requireCodexProfile(getSettings?.(), id)
  validateCodexProfileArgs(profile, agentArgs)
  await codexProfileSecret(profile)
  if (!profile.linked) {
    await verifyCodexProfileHome(codexProfileHome(id))
  }
  assertCodexProfileCurrent(profile, getSettings?.()?.codexProfiles)
}

export async function prepareTerminalCodexProfile(
  id: string,
  getSettings: GetSettings,
  agentArgs?: string
) {
  const settings = getSettings?.()
  const profile = requireCodexProfile(settings, id)
  validateCodexProfileArgs(profile, agentArgs)
  const home = await prepareCodexProfileHome(profile, {
    hooks: isAgentStatusHooksEnabledForAgent(settings, 'codex')
  })
  return {
    home,
    validateDispatch: () => assertCodexProfileCurrent(profile, getSettings?.()?.codexProfiles)
  }
}

// Give only the provider a copy containing the secret. Pane metadata and saved recipes retain the ID.
export async function terminalCodexProfileSpawnOptions(
  options: PtySpawnOptions,
  home: string,
  getSettings: GetSettings
): Promise<PtySpawnOptions> {
  const id = codexProfileIdForHome(home)
  if (
    !id ||
    home !== codexProfileHome(id) ||
    options.env?.[CODEX_PROFILE_ENV] !== id ||
    options.launchAgent !== 'codex'
  ) {
    throw new Error('Codex profile home mismatch.')
  }
  const settings = getSettings?.()
  const profile = requireCodexProfile(settings, id)
  const { env, envToDelete } = codexProfileEnvironment(
    options.env,
    settings?.codexProfiles ?? [],
    profile,
    home,
    await codexProfileSecret(profile)
  )
  env.ORCA_CODEX_HOME = home
  return {
    ...options,
    env,
    envToDelete: [
      ...new Set([
        ...(options.envToDelete ?? []).filter(
          (name) => !['CODEX_HOME', 'ORCA_CODEX_HOME'].includes(name.toUpperCase())
        ),
        ...envToDelete
      ])
    ]
  }
}

export function stripRelayKeysFromOfficialCodex(
  options: PtySpawnOptions,
  getSettings: GetSettings
): void {
  const profiles = getSettings?.()?.codexProfiles ?? []
  const keys = codexProfileEnvDeletions(options.env ?? {}, profiles)
  if (!keys.length) {
    return
  }
  options.envToDelete = [...new Set([...(options.envToDelete ?? []), ...keys])]
  if (options.env) {
    for (const name of keys) {
      delete options.env[name]
    }
  }
}
