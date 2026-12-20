import { agentSessionListedIn } from '../../agent-session/records/agent-session-record-shown-name'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { validSessionDestination } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { RuntimeMobileSessionProjectionHost } from './runtime-mobile-session-projection-contract'
import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import { isStructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { agentVerdictFields } from '../../../../shared/agent-status/lifecycle/agent-main-agent-verdict'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import type {
  RuntimeMobileSessionAgentTab,
  RuntimeMobileSessionAgentTabStatus
} from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'

/** A chat tab with the state it shows: the host's own structured row for its session, as desktop draws it. */
export function withStructuredChatStatus(
  tab: RuntimeMobileSessionAgentTab,
  worktreeId: string,
  getRowsForPane: (paneKey: string) => readonly AgentStatusIpcPayload[],
  host: Pick<RuntimeMobileSessionProjectionHost, 'getStructuredConversation'> = {}
): RuntimeMobileSessionAgentTab {
  const { codexProviderId: _id, chatStatus: _status, ...rest } = tab
  const record = host.getStructuredConversation?.(tab.sessionId)
  if (
    record &&
    (record.location?.executionHostId !== LOCAL_EXECUTION_HOST_ID ||
      !agentSessionListedIn(record.location, worktreeId))
  ) {
    return rest
  }
  const paneKey = chatPaneKey(tab.sessionId)
  let row: AgentStatusIpcPayload | undefined
  for (const candidate of getRowsForPane(paneKey)) {
    if (
      (candidate.worktreeId === worktreeId ||
        (record && candidate.worktreeId === record.location.workspaceId)) &&
      (!record ||
        ((!candidate.agentType || candidate.agentType === record.provider) &&
          candidate.codexProviderId === record.codexProviderId)) &&
      validSessionDestination(candidate.agentType, candidate.codexProviderId) &&
      candidate.restoredUnconfirmed !== true &&
      candidate.providerSessionOnly !== true &&
      (!row || candidate.receivedAt > row.receivedAt)
    ) {
      row = candidate
    }
  }
  const rowAgent = isStructuredAgentId(row?.agentType) ? row?.agentType : undefined
  const agent = record?.provider ?? rowAgent ?? tab.agent
  const storedId = record ? record.codexProviderId : tab.codexProviderId
  const id = !record && rowAgent ? row?.codexProviderId : storedId
  const current = !validSessionDestination(agent, id)
    ? { ...rest, agent }
    : agent === tab.agent && id === tab.codexProviderId
      ? tab
      : { ...rest, agent, ...(id ? { codexProviderId: id } : {}) }
  if (!row) {
    return current
  }
  const chatStatus: RuntimeMobileSessionAgentTabStatus = {
    state: row.state,
    ...(row.workingMode ? { workingMode: row.workingMode } : {}),
    ...agentVerdictFields(row),
    updatedAt: row.receivedAt,
    ...(row.evidenceObservedAt !== undefined ? { evidenceObservedAt: row.evidenceObservedAt } : {}),
    ...(row.structuredHost === 'owned' ? { structuredHostOwned: true as const } : {})
  }
  return { ...current, chatStatus }
}
