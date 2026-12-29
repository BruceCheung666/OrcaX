import { agentSessionRecordShownName } from '../../../agent-session/records/agent-session-record-shown-name'
import { defaultAgentChatLabel } from '#shared/agent-session/conversation-naming/agent-session-chat-label'
import { structuredChatDisplayName } from '#shared/agent-session/view/structured-chat-row-name'
import { homeBotName } from '../../../../bots/chats/bot-session-tabs'
import type { AgentType } from '#shared/agent-status/contracts/agent-status-types'
import { resolveLineageRunningSession } from '../../addressing/session-lineage/structured-session-lineage'
import type { SenderNamingSources } from './orchestration-sender-name'

/** A chat's own name (the person's rename, else its saved name) and the label its tab falls back to. */
export function structuredChatNaming(
  sessionId: string,
  sources: Pick<SenderNamingSources, 'records' | 'chatTab' | 'store'>
): {
  ownName: string | null
  chatName: string | null
  fallback: string
  agent: AgentType
  codexProviderId?: string
  bot: boolean
} | null {
  const running = resolveLineageRunningSession(sources.records, sessionId)
  const record = running.kind === 'here' ? running.record : null
  if (!record) {
    return null
  }
  const { location, provider, conversationNameSource } = record
  const tab = sources.chatTab(location.workspaceId, record.sessionId)
  const fallback = tab?.label.trim() || defaultAgentChatLabel(provider)
  const shown = sources.records ? agentSessionRecordShownName(sources.records, record) : null
  const botName = homeBotName(sources.store, location.workspaceId)
  const name = structuredChatDisplayName(tab?.customLabel, shown, '', conversationNameSource)
  return {
    ownName: botName || name || null,
    chatName: name || null,
    fallback,
    agent: provider,
    ...(record.codexProviderId ? { codexProviderId: record.codexProviderId } : {}),
    bot: Boolean(botName)
  }
}
