import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import type { BotAgent } from '../../../../shared/bot-types'
import type { BotToolsHome, BotToolsFolder } from '../../../bots/bot-tools-home'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { InvalidArgumentError } from '../core'
import { claudeConfigDirEnvPatch } from '../../../claude/structured/launch/claude-config-dir-pin'
import { lazyAgentAccountLaunchContext } from '../../agent-session/launch/structured-agent-account-launch-env'
import {
  resolveHostStructuredAgentLaunchEnvironment,
  structuredAgentHostLaunchSources
} from '../../agent-session/launch/structured-agent-launch-support'
import { structuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-metadata'
import { botProviderBinding } from '../../../bots/bot-agent-destination'
import { codexProviderHome } from '../../../codex/providers/codex-provider-paths'
import { requireLegacyAgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'

/** A tools folder with the CLI and account a new Claude Code or Codex chat runs; else its env. */
export async function toolsHomeFor(
  runtime: OrcaRuntimeService,
  agent: BotAgent,
  folder: BotToolsFolder,
  codexProviderId?: string
): Promise<BotToolsHome> {
  if (agent === THIRD_PARTY_CODEX) {
    const providerSettings = () => runtime.requireStore().getSettings()
    const settings = providerSettings()
    const binding = botProviderBinding(settings, {}, { agent, codexProviderId })
    const program = structuredAgentRuntimeMetadata(agent)?.chatProgram
    if (!program || !binding.codexProviderId) {
      throw new InvalidArgumentError(`${agent} isn't available on this computer.`)
    }
    const base = await resolveHostStructuredAgentLaunchEnvironment(agent, settings)
    const { command, prefixArgs, env } = await program.resolve(base, settings)
    return {
      ...folder,
      agent,
      command,
      prefixArgs: [...prefixArgs],
      env,
      accountHome: codexProviderHome(binding.codexProviderId),
      codexProviderId: binding.codexProviderId,
      providerSettings
    }
  }
  if (agent !== 'claude' && agent !== 'codex') {
    return { ...folder, agent, resolveLaunch: lazyAgentAccountLaunchContext(agent, runtime) }
  }
  const release = new AbortController()
  try {
    const sources = await structuredAgentHostLaunchSources(agent, runtime, release.signal)
    const program = structuredAgentRuntimeMetadata(agent)?.chatProgram
    if (!program) {
      throw new InvalidArgumentError(`${agent} isn't available on this computer.`)
    }
    const { command, prefixArgs, env } = await program.resolve(sources.env, sources.commandSettings)
    const home = requireLegacyAgentSessionAccountHome(sources.accountHome).path
    // As a chat's launch pins it: only a non-default home; the CLI then reads the config dir its env names.
    const cliEnv = agent === 'claude' ? { ...env, ...claudeConfigDirEnvPatch(home, { env }) } : env
    return {
      ...folder,
      agent,
      command,
      prefixArgs: [...prefixArgs],
      env: cliEnv,
      accountHome: agent === 'claude' ? cliEnv.CLAUDE_CONFIG_DIR?.trim() || null : home
    }
  } finally {
    release.abort()
  }
}
