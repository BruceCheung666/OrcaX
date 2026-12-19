// A teammate's messages held in Orca Cloud for a shared agent's host that was away: drawn in their
// chat as sent messages until the host's journal has them, each with the cloud's word on it.
import { agentJournalSubmissionKey } from '../../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import {
  isSharedBotNewChatId,
  type SharedBotHostView
} from '../../../../../../../shared/bots/shared-bot-hosts'
import type { StructuredAgentSessionOptimisticMessage } from '../../../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import type { NativeChatDeliveryNotice } from '../../../messages/rows/NativeChatMessageRow'

export type SharedBotHeldMessages = {
  /** Drawn after the chat's rows; the host's own row replaces each once it records it. */
  messages: readonly StructuredAgentSessionOptimisticMessage[]
  notices: ReadonlyMap<string, NativeChatDeliveryNotice>
  /** False for a new chat's placeholder: its host has nothing of it to read, held messages or not,
   *  until the tab moves to the chat the host starts for it. */
  readable: boolean
}

const NONE: SharedBotHeldMessages = { messages: [], notices: new Map(), readable: true }

export type SharedBotHeldWords = {
  waiting: (owner: string) => string
  notSent: string
}

/** One chat's held messages on its shared host: Waiting, then nothing once delivered, or Not sent. */
export function sharedBotHeldMessages(
  host: SharedBotHostView | null,
  sessionId: string,
  words: SharedBotHeldWords,
  sendAgain: (clientMessageId: string) => void
): SharedBotHeldMessages {
  const held = host?.held.filter((message) => message.sessionId === sessionId) ?? []
  if (!host || held.length === 0) {
    return isSharedBotNewChatId(sessionId) ? { ...NONE, readable: false } : NONE
  }
  const notices = new Map<string, NativeChatDeliveryNotice>()
  for (const message of held) {
    const id = agentJournalSubmissionKey(message.clientMessageId)
    if (message.state === 'waiting') {
      notices.set(id, { text: words.waiting(host.ownerName), waiting: true })
    } else if (message.state === 'not_sent') {
      notices.set(id, {
        text: words.notSent,
        onSendAgain: () => sendAgain(message.clientMessageId)
      })
    }
  }
  return {
    messages: held.map((message) => ({
      clientMessageId: message.clientMessageId,
      body: {
        kind: 'message',
        role: 'user',
        // Its files are named under its words, so a message of files alone still draws a row.
        blocks: [
          {
            type: 'text',
            text: [message.text, ...message.attachments].filter(Boolean).join('\n\n')
          }
        ]
      },
      queuedAt: message.sentAt
    })),
    notices,
    readable: !isSharedBotNewChatId(sessionId)
  }
}

export const EMPTY_HELD_MESSAGES = NONE
