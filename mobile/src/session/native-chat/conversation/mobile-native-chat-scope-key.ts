import { encodeNativeChatTranscriptIdentity } from '../../../../../src/shared/native-chat/transcript/messages/native-chat-transcript-retention'

export function mobileChatSourceIdentity(
  hostId: string,
  worktreeId: string,
  executionHost?: string
) {
  return encodeNativeChatTranscriptIdentity([
    hostId,
    worktreeId,
    ...(executionHost && executionHost !== 'local' ? [executionHost] : [])
  ])
}

export function chatTabPrefix(executionHost?: string): string {
  return executionHost && executionHost !== 'local'
    ? `@exec/${encodeURIComponent(executionHost)}/`
    : ''
}

export function chatTabBelongsTo(id: string, executionHost?: string): boolean {
  const prefix = chatTabPrefix(executionHost)
  return prefix ? id.startsWith(prefix) : !id.startsWith('@exec/')
}

export function scopedChatTabId(id: string, executionHost?: string): string {
  return chatTabPrefix(executionHost) + id
}

// Scope composer drafts/chips by host, workspace and tab so switching cannot leak input into another terminal.
export function mobileNativeChatScopeKey(
  hostId: string,
  worktreeId: string,
  tabId: string | null,
  executionHost?: string
): string | null {
  return tabId ? `${hostId}\0${worktreeId}\0${scopedChatTabId(tabId, executionHost)}` : null
}
