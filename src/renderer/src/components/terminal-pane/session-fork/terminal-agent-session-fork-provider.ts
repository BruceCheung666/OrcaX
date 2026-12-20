import { isTuiAgentEnabled } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import { resolveCodexProvider } from '../../../../../shared/agent-accounts/codex/codex-providers'
import { readHostAgentStartupSettings } from '@/runtime/agent-launch-settings/agent-launch-settings-transport'
import {
  captureWebSessionIntentOwner,
  matchesWebSessionIntentOwner
} from '@/runtime/web-session-tabs-sync/identity/web-runtime-session-environment'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { useAppStore } from '@/store/index'
import type { PreparedAgentSessionFork } from './terminal-agent-session-fork'

export async function forkProviderAvailable(
  fork: PreparedAgentSessionFork,
  hostId: ExecutionHostId | undefined
): Promise<boolean> {
  if (!hostId || hostId !== fork.executionHostId || !fork.codexProviderId) {
    return false
  }
  const host = parseExecutionHostId(hostId)
  const owner = host?.kind === 'runtime' ? captureWebSessionIntentOwner(host.environmentId) : null
  const settings = owner
    ? await readHostAgentStartupSettings(owner).catch(() => null)
    : host?.kind === 'local'
      ? useAppStore.getState().settings
      : null
  return Boolean(
    settings &&
    (!owner || matchesWebSessionIntentOwner(owner)) &&
    isTuiAgentEnabled('codex-third-party', settings.disabledTuiAgents) &&
    resolveCodexProvider(settings, fork.codexProviderId)
  )
}
