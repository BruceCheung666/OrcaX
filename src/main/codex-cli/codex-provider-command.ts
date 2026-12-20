import { delimiter, dirname, isAbsolute, normalize } from 'node:path'
import { structuredAgentCommandPlan } from '../../shared/agent-launch/startup/tui-agent-launch-command-override'
import { resolveExecutableCommandAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution'
import { isSpawnableCommand } from '../../shared/shell/command-resolution/node-cli-command-resolution'
import { readEnvironmentVariable } from '../../shared/shell/launch/environment-overlay'
import {
  isUnderWindowsDriveMount,
  readGuestWindowsDriveMountsAsync,
  withoutWindowsDriveMountDirs
} from '../wsl/filesystem/wsl-guest-windows-drive-path'
import { resolveCodexCommandAsync } from './command'
import { isWindowsOnlyAgentCommand } from './windows-only-agent-cli'

const codexProgram = /(?:^|[/\\])codex(?:\.(?:cmd|exe|bat))?$/i

/** The host setting selects the binary. A pane's command may only confirm that selection. */
export async function resolveCodexProviderExecutable(
  configured: string | undefined,
  options: { requestedProgram?: string; pathEnv?: string; signal?: AbortSignal } = {}
): Promise<string | null> {
  const { requestedProgram, signal } = options
  const pathEnv = (options.pathEnv ?? readEnvironmentVariable(process.env, 'PATH') ?? '')
    .split(delimiter)
    .filter(isAbsolute)
    .join(delimiter)
  const override = configured?.trim()
  const plan = override ? structuredAgentCommandPlan(override, process.platform) : null
  if (override && (!plan || plan.prefixArgs.length || !codexProgram.test(plan.program))) {
    return null
  }
  const mounts = await readGuestWindowsDriveMountsAsync()
  signal?.throwIfAborted()
  const command = plan
    ? await resolveExecutableCommandAsync(plan.program, {
        pathEnv: withoutWindowsDriveMountDirs(pathEnv, mounts),
        signal
      })
    : await resolveCodexCommandAsync({ pathEnv, signal })
  if (
    !command ||
    !isAbsolute(command) ||
    isWindowsOnlyAgentCommand(command) ||
    isUnderWindowsDriveMount(dirname(command), mounts) ||
    !isSpawnableCommand(process.platform, command)
  ) {
    return null
  }
  if (
    requestedProgram &&
    !/^codex(?:\.(?:cmd|exe|bat))?$/i.test(requestedProgram) &&
    requestedProgram !== plan?.program &&
    normalize(requestedProgram) !== normalize(command)
  ) {
    return null
  }
  return command
}
