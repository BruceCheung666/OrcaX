import type { RuntimeMobileSessionTerminalTab } from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import type { RuntimeAgentRowSnapshot } from '../../workspaces/process-listing/runtime-hook-agent-row-selection'
import type { RuntimeMobileSessionProjectionHost } from './runtime-mobile-session-projection-contract'
import type { RuntimeHookAgentRowLookup } from './runtime-mobile-agent-status-projection'

type Launch = Pick<RuntimePtyWorktreeRecord, 'codexProviderId' | 'launchAgent'>

/** A reused pane can still have the old tab's draft and hook status. */
export function mobileTerminalDestination(
  tab: RuntimeMobileSessionTerminalTab,
  live: Launch | null
): RuntimeMobileSessionTerminalTab {
  const current = live?.codexProviderId
  const previous = tab.codexProviderId
  if (!live || current === previous) {
    if (tab.agentStatus && tab.agentStatus.codexProviderId !== previous) {
      return { ...tab, agentStatus: null }
    }
    return tab
  }
  const {
    codexProviderId: _id,
    launchAgent: _agent,
    launchDraft: _draft,
    launchDraftCreatedAt: _createdAt,
    agentStatus: _status,
    aiVaultTitle: _title,
    ...rest
  } = tab
  return {
    ...rest,
    ...(current
      ? { launchAgent: THIRD_PARTY_CODEX, codexProviderId: current }
      : live.launchAgent
        ? { launchAgent: live.launchAgent }
        : {})
  }
}

export function mobileHookRows(
  rows: AgentStatusIpcPayload[],
  tab: RuntimeMobileSessionTerminalTab
) {
  return rows.every((row) => row.codexProviderId === tab.codexProviderId)
    ? rows
    : rows.filter((row) => row.codexProviderId === tab.codexProviderId)
}

export function mobileSessionIdentity(
  hook: RuntimeHookAgentRowLookup,
  retained: RuntimeAgentRowSnapshot | null
) {
  const providerSession = hook.providerSession ?? retained?.providerSession
  if (!providerSession) {
    return {}
  }
  const orcaSessionId = hook.providerSession ? hook.orcaSessionId : retained?.orcaSessionId
  const codexProviderId = hook.providerSession
    ? hook.providerSessionCodexProviderId
    : retained?.payload.codexProviderId
  return {
    providerSession,
    ...(codexProviderId ? { codexProviderId } : {}),
    ...(orcaSessionId !== undefined ? { orcaSessionId } : {})
  }
}

export function appliedSessionOptionsOf(
  pty: RuntimePtyWorktreeRecord | null,
  host: RuntimeMobileSessionProjectionHost
): Pick<RuntimeMobileSessionTerminalTab, 'appliedSessionOptions'> {
  const values = pty ? host.getUntypedLaunchSessionOptions(pty) : undefined
  return values ? { appliedSessionOptions: { ...values } } : {}
}
