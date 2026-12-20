import type { AgentStatusIpcPayload } from '../../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import { validSessionDestination } from '../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'

type PaneRows = {
  getAgentStatusRowsForPane: (
    paneKey: string
  ) => readonly Pick<
    AgentStatusIpcPayload,
    | 'providerSession'
    | 'providerSessionOnly'
    | 'restoredUnconfirmed'
    | 'codexProviderId'
    | 'agentType'
  >[]
}

/** The conversations this pane's live agent reported: never a launch-only or restored-from-disk row,
 *  which outlive the process that wrote them. */
function livePaneRows(runtime: PaneRows, paneKey: string) {
  return runtime
    .getAgentStatusRowsForPane(paneKey)
    .filter(
      (row) => row.providerSession?.id && !row.providerSessionOnly && !row.restoredUnconfirmed
    )
}

export function paneLiveSessions(runtime: PaneRows, paneKey: string): string[] {
  return livePaneRows(runtime, paneKey).map((row) => row.providerSession!.id)
}

/** A session ID may appear in more than one provider home. */
export type PaneConversation = 'own' | 'other' | 'different-provider' | 'unknown'

export function paneConversation(
  runtime: PaneRows,
  paneKey: string,
  sessionId: string,
  codexProviderId?: string
): PaneConversation {
  const rows = livePaneRows(runtime, paneKey)
  const matching = rows.filter((row) => row.providerSession?.id === sessionId)
  if (matching.length === 0) {
    return rows.length ? 'other' : 'unknown'
  }
  return matching.every(
    (row) =>
      row.codexProviderId === codexProviderId &&
      validSessionDestination(row.agentType, row.codexProviderId)
  )
    ? 'own'
    : 'different-provider'
}
