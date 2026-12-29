import {
  CODEX_MINIMUM_SUPPORTED_VERSION,
  parseCodexCliVersion
} from '../../../../shared/agent-launch/startup/codex-cli-installation'
import {
  checkAgentCliVersion,
  readAgentCliVersion,
  type AgentCliVersionReader
} from '../../../agent-launch/preflight/agent-cli-version-probe'
import { AgentCliInstallationError } from '../../../native-chat/agent-launch/agent-cli-installation-error'
import type { StructuredAgentLaunchResolver } from '../../../runtime/agent-session/launch/structured-agent-launch-composition'
import {
  resolveProviderChildEnv,
  type ProviderProcessLaunch
} from '../../../provider-process/provider-process-launch'

export const readCodexCliVersion: AgentCliVersionReader = (input) =>
  readAgentCliVersion(input, parseCodexCliVersion)

export async function requireSupportedCodexCli(
  input: Parameters<AgentCliVersionReader>[0],
  readVersion: AgentCliVersionReader = readCodexCliVersion
): Promise<string | null> {
  const check = await checkAgentCliVersion(input, [CODEX_MINIMUM_SUPPORTED_VERSION], readVersion)
  if (check.status === 'tooOld') {
    throw AgentCliInstallationError.tooOld('codex', check)
  }
  if (check.status !== 'ready') {
    console.warn(`[codex-cli-version] Could not verify ${input.program}; allowing structured chat`)
  }
  return check.version
}

/** Version and freshness probes must never retain a provider key or an inherited official account. */
export function codexCliProbeEnvironment(
  launch: Pick<ProviderProcessLaunch, 'env' | 'envToDelete'> & {
    codexProviderId?: string
    codexHome?: string | null
  }
): NodeJS.ProcessEnv {
  if (!launch.codexProviderId) {
    return resolveProviderChildEnv(launch, process.env)
  }
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(launch.env ?? {})) {
    if (
      /^(path|pathext|systemroot|comspec|windir|tmp|temp|tmpdir|lang|lc_all|orca_background_launch)$/i.test(
        key
      )
    ) {
      env[key] = value
    }
  }
  if (launch.codexHome) {
    env.CODEX_HOME = launch.codexHome
    env.HOME = launch.codexHome
    env.USERPROFILE = launch.codexHome
  }
  return env
}

/** Check every acquired child against the same sealed launch the app-server will use. */
export function withSupportedCodexCli<
  L extends ProviderProcessLaunch & { prefixArgs?: readonly string[] }
>(
  resolveLaunch: StructuredAgentLaunchResolver<L>,
  readVersion: AgentCliVersionReader = readCodexCliVersion
): StructuredAgentLaunchResolver<L> {
  return async (request) => {
    const launch = await resolveLaunch(request)
    const codexVersion = await requireSupportedCodexCli(
      {
        program: launch.command,
        prefixArgs: launch.prefixArgs,
        cwd: launch.cwd,
        env: codexCliProbeEnvironment(launch)
      },
      readVersion
    )
    // A shared app-server pool keys on the version, so an upgrade starts new servers.
    return codexVersion ? { ...launch, codexVersion } : launch
  }
}
