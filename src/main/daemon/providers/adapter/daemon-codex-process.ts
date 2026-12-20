import { CodexProviderTerminalError } from '../../../../shared/agent-launch/startup/codex-provider-terminal-errors'
import { CODEX_PROVIDER_PTY_PROTOCOL_VERSION } from '../../protocol/daemon-protocol-version'
import type { DaemonPtySpawnContext } from './daemon-pty-spawn-request'
import { resolveSafePtyDefaultCwd } from '../../../providers/working-directory/default-cwd'
import type { CodexProviderPtyProcess } from '../../../providers/pty/provider-contract'

export async function prepareDaemonCodexProcess(
  context: Pick<DaemonPtySpawnContext, 'opts' | 'attachOnly' | 'effectiveCwd' | 'wslDistro'>,
  protocolVersion: number
): Promise<CodexProviderPtyProcess | undefined> {
  const { opts } = context
  if (context.attachOnly) {
    return undefined
  }
  const direct = opts.launchAgent === 'codex-third-party'
  if (!direct && opts.codexProviderId === undefined && !opts.prepareCodexProcess) {
    return undefined
  }
  if (
    !direct ||
    protocolVersion < CODEX_PROVIDER_PTY_PROTOCOL_VERSION ||
    !opts.codexProviderId ||
    !opts.prepareCodexProcess ||
    context.wslDistro
  ) {
    throw new CodexProviderTerminalError('isolationUnavailable')
  }
  const { buildInheritedLocalPtyEnvironment } =
    await import('../../../providers/local-pty/local-pty-spawn-environment')
  const child = await opts.prepareCodexProcess(
    buildInheritedLocalPtyEnvironment(opts.env, opts.envToDelete),
    context.effectiveCwd || resolveSafePtyDefaultCwd()
  )
  const { stageCodexProviderDaemonRelay } =
    await import('../../../codex/providers/codex-provider-runtime')
  await stageCodexProviderDaemonRelay(opts.codexProviderId, child.env)
  return child
}
