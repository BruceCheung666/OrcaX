import type { AgentSessionQueuedMessage } from '../requests/agent-session-queued-message-wire'
import type { QueuedMessageCard } from './structured-agent-session-queued-cards'

export function queueDestinationCursor(session: {
  chatAgent?: string
  chatCodexProviderId?: string
}) {
  let agent = session.chatAgent
  let providerId = session.chatCodexProviderId
  return (message: AgentSessionQueuedMessage, resumeEligible: boolean) => {
    const targetsOtherAgent =
      message.targetAgent !== undefined &&
      session.chatAgent !== undefined &&
      (message.targetAgent !== session.chatAgent ||
        message.codexProviderId !== session.chatCodexProviderId)
    let switchesTo: string | undefined
    if (message.targetAgent) {
      // Returned/paused cards will not auto-drain ahead of waiting cards, so compare them against chatAgent without advancing the cursor.
      const priorAgent = resumeEligible ? agent : session.chatAgent
      const priorProviderId = resumeEligible ? providerId : session.chatCodexProviderId
      if (
        priorAgent !== undefined &&
        (message.targetAgent !== priorAgent || message.codexProviderId !== priorProviderId)
      ) {
        switchesTo = message.targetAgent
      }
      if (resumeEligible) {
        agent = message.targetAgent
        providerId = message.codexProviderId
      }
    }
    return { targetsOtherAgent, switchesTo }
  }
}

/** The first eligible waiting card that will move the chat to another agent, or null. */
export function queuedAgentSwitch(
  cards: readonly QueuedMessageCard[]
): { agent: string; messageId: string; codexProviderId?: string } | null {
  const match = cards.find((card) => card.resumeEligible && card.switchesTo !== undefined)
  return match?.switchesTo
    ? {
        agent: match.switchesTo,
        messageId: match.messageId,
        ...(match.switchesToCodexProviderId
          ? { codexProviderId: match.switchesToCodexProviderId }
          : {})
      }
    : null
}
