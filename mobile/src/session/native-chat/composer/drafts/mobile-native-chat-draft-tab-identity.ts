import {
  isStructuredAgentSessionHostTabId,
  structuredAgentSessionHostTabId
} from '../../../../../../src/shared/agent-session/view/structured-agent-session-host-tab-id'
import { scopedChatTabId } from '../../conversation/mobile-native-chat-scope-key'
import type { MobileNativeChatSavedDraft } from './mobile-native-chat-saved-drafts'

export type MobileNativeChatListedChat = { id: string; sessionId: string }

/** Unlisted tabs whose chat is listed under another id, with that id. */
export function reopenedTabs(
  {
    listedChats,
    sessions
  }: { listedChats: readonly MobileNativeChatListedChat[]; sessions: ReadonlyMap<string, string> },
  tabIds: Iterable<string> = sessions.keys()
): Map<string, string> {
  const listed = new Set(listedChats.map((chat) => chat.id))
  const key = (tabId: string, sessionId: string) =>
    `${tabId.match(/^@exec\/[^/]+\//)?.[0] ?? ''}${sessionId}`
  const tabOfSession = new Map(listedChats.map((chat) => [key(chat.id, chat.sessionId), chat.id]))
  const reopened = new Map<string, string>()
  for (const tabId of tabIds) {
    const current = tabOfSession.get(key(tabId, sessions.get(tabId) ?? ''))
    if (current !== undefined && !listed.has(tabId)) {
      reopened.set(tabId, current)
    }
  }
  return reopened
}

export function savedDraftTabs(
  drafts: ReadonlyMap<string, MobileNativeChatSavedDraft>,
  workspace: { legacyHost?: string; sessions: Map<string, string> }
) {
  const saved = new Map<string, MobileNativeChatSavedDraft>()
  for (const [id, draft] of drafts) {
    // Older drafts predate provider bindings and stored only a bare tab ID.
    const bound =
      draft.targetSelection?.codexProviderId ||
      draft.targetSelection?.pickedFromCodexProviderId ||
      draft.queued?.some((send) => send.targetSelection?.codexProviderId) ||
      draft.inFlight.some((send) => send.targetSelection?.codexProviderId)
    const tabId = draft.hostScoped || bound ? id : scopedChatTabId(id, workspace.legacyHost)
    if (tabId !== id && drafts.has(tabId)) {
      continue
    }
    saved.set(tabId, draft)
    const bareId = tabId.replace(/^@exec\/[^/]+\//, '')
    const session =
      draft.sessionId ??
      (isStructuredAgentSessionHostTabId(bareId)
        ? bareId.slice(structuredAgentSessionHostTabId('').length)
        : undefined)
    if (session && !workspace.sessions.has(tabId)) {
      workspace.sessions.set(tabId, session)
    }
  }
  return saved
}
