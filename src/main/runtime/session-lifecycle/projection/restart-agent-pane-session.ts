import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import { codexProviderRecordingMatches } from '#shared/agent-launch/startup/codex-provider-destination'
import type { PaneRestartSession } from './restart-agent-pane-types'

type RestartDestination = Pick<PaneRestartSession, 'agent' | 'codexProviderId'>

export function resolvePaneRestartDestination(
  pty: Pick<RuntimePtyWorktreeRecord, 'codexProviderId' | 'launchConfig'>,
  session: RestartDestination
): RestartDestination | null {
  const recorded = pty.codexProviderId ?? pty.launchConfig?.codexProviderId
  const id = session.codexProviderId ?? recorded
  if (
    !codexProviderRecordingMatches(session.agent, id, recorded) ||
    (pty.launchConfig?.codexProviderId !== undefined &&
      pty.launchConfig.codexProviderId !== recorded)
  ) {
    return null
  }
  return { agent: session.agent, ...(id ? { codexProviderId: id } : {}) }
}
