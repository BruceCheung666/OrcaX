import { AGENT_CONVERSATION_REFUSAL_CODES as CODES } from '#shared/agent-conversations/agent-conversation-contracts'
import type { AgentForkRequest } from '#shared/rpc-contract/agent-conversation-params'
import { isTuiAgent } from '#shared/agent-launch/catalog/tui-agent-config'
import { agentSessionAccountHomesEqual } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { agentSessionExecutionLocationsEqual } from '#shared/agent-session/lifecycle/agent-session-record'
import { isCompletedAgentReplyTurn } from '#shared/agent-conversations/agent-chat-entries'
import { readAgentJournalTurn } from '#shared/agent-session/lifecycle/records/agent-session-turn-record'
import { agentDrivesSession } from '../../native-chat/agent-session-wire/providers/structured-agent-session-provider-support'
import { structuredAgentSessionForkBoundary } from '../../native-chat/agent-session-wire/acquisition/structured-agent-session-fork-boundary'
import { activeProviderContext } from '#shared/agent-session/conversation-context/agent-session-provider-context'
import { isNativeLocalLocation } from '#shared/execution-host/execution-host'
import { resolveLineageRunningSession } from '../orchestration/addressing/session-lineage/structured-session-lineage'
import {
  requireInstalledStructuredHost,
  requireStructuredAgentAudience
} from '../rpc/methods/structured-sessions/creation/structured-agent-session-gate'
import type { RpcContext } from '../rpc/core'
import { resolveAgentConversation } from './agent-conversation-address'
import { AgentConversationRefusal } from './agent-conversation-refusal'
import { resolveTerminalForkSource } from './agent-terminal-fork-source'

export async function resolveAgentForkSource(ctx: RpcContext, request: AgentForkRequest) {
  const resolved = await resolveAgentConversation(ctx.runtime.parts.host, request.id)
  if (request.throughItemId && (resolved.kind === 'terminal' || request.surface === 'terminal')) {
    throw new AgentConversationRefusal(
      CODES.terminalUnsupported,
      'Terminal forks only support the latest reply. Use --through between chats only.'
    )
  }
  if (resolved.kind === 'terminal') {
    return resolveTerminalForkSource(ctx, resolved.orcaSessionId)
  }
  const running = resolveLineageRunningSession(resolved.store, resolved.record.sessionId)
  if (running.kind !== 'here') {
    throw new AgentConversationRefusal(
      CODES.unavailable,
      running.kind === 'other-host'
        ? 'This agent runs on another execution host. Add --environment <host> to fork it there.'
        : 'OrcaX cannot verify this chat after /clear. Open the source chat and try again.'
    )
  }
  const { sessionId } = running
  requireStructuredAgentAudience(ctx, running.record.provider)
  const host = await requireInstalledStructuredHost(ctx, sessionId)
  const { store } = host.deps
  const record = store.requireWritableRecord(sessionId)
  const { provider: agent, codexProviderId, location } = record
  if (
    !isTuiAgent(agent) ||
    !agentDrivesSession(host.deps.agents, record) ||
    !isNativeLocalLocation(location) ||
    sessionId.startsWith('bot-group-')
  ) {
    throw new AgentConversationRefusal(
      CODES.forkUnavailable,
      'This chat has no supported fork destination on this host.'
    )
  }
  const admissions = store.admittedSendCount(sessionId)
  const requireCurrent = () => {
    const current = store.requireWritableRecord(sessionId)
    const lineage = resolveLineageRunningSession(resolved.store, resolved.record.sessionId)
    if (
      lineage.kind !== 'here' ||
      lineage.sessionId !== sessionId ||
      current.provider !== agent ||
      current.codexProviderId !== codexProviderId ||
      !agentSessionAccountHomesEqual(current.accountHome, record.accountHome) ||
      !agentSessionExecutionLocationsEqual(current.location, location) ||
      activeProviderContext(current).head?.linkId !== activeProviderContext(record).head?.linkId ||
      current.rewind?.phase === 'prepared' ||
      current.rewind?.phase === 'provider-succeeded' ||
      current.conversationCommand?.phase === 'prepared' ||
      current.conversationCommand?.state === 'unknown' ||
      store.admittedSendCount(sessionId) !== admissions
    ) {
      throw new AgentConversationRefusal(
        CODES.forkUnavailable,
        'The source chat changed or is in transition. Read it again before forking.'
      )
    }
  }
  const work = await host.reads.currentWorkAtRest(sessionId)
  if (!work || work.working() || work.hasActionablePrompt()) {
    throw new AgentConversationRefusal(
      CODES.forkUnavailable,
      'The source chat is busy. Wait for the current turn to finish before forking.'
    )
  }
  const { snapshot } = await host.forkBoundary(
    sessionId,
    request.throughItemId ?? null,
    undefined,
    false
  )
  const reply = snapshot.items.find(
    (item) => item.body.kind === 'message' && item.body.role === 'assistant'
  )
  const turnScope = reply?.turnScope
  const turn =
    turnScope?.kind === 'turn'
      ? readAgentJournalTurn(
          snapshot.items.find((item) => item.itemId === turnScope.turnItemId)?.body
        )
      : null
  if (
    !reply ||
    (request.throughItemId && request.throughItemId !== reply.itemId) ||
    (turnScope?.kind === 'turn' && !isCompletedAgentReplyTurn(turn))
  ) {
    throw new AgentConversationRefusal(
      CODES.forkUnavailable,
      'No matching finished assistant reply in this chat. Choose an itemId from `orcax agent read <id> --json`.'
    )
  }
  if (
    request.surface === 'terminal' &&
    (!structuredAgentSessionForkBoundary(snapshot, record, reply.itemId)?.latest ||
      activeProviderContext(record).pendingClear)
  ) {
    throw new AgentConversationRefusal(
      CODES.forkUnavailable,
      'The latest turn has no finished reply. A terminal can only fork at the tip of the conversation.'
    )
  }
  requireCurrent()
  return {
    kind: 'chat' as const,
    host,
    agent,
    codexProviderId,
    workspaceId: location.workspaceId,
    record,
    forkFrom: { sessionId, throughItemId: reply.itemId },
    requireCurrent
  }
}

export type AgentForkSource = Awaited<ReturnType<typeof resolveAgentForkSource>>
