import type { AgentMessageSource } from '../../../shared/agent-session/journal/agent-session-message-source'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  sendAgentTurn,
  type StructuredAgentTurnHost,
  type StructuredSessionTurnOutcome
} from '../../runtime/orchestration/turn-delivery/send-agent-turn'
import { mintAgentSessionOperationId } from '../../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import type { TookOverNotice } from '../../../shared/native-chat/took-over-notice'
import {
  assertBotRunWanted,
  botMessageBody,
  botRunAdmission,
  type BotRunFields
} from '../runs/bot-run-message-body'
import { assertBotRunDestination, botRunDestination } from '../bot-agent-destination'
import type { BotChatHost } from './bot-chat-session'

export { botMessageBody, type BotRunFields } from '../runs/bot-run-message-body'

/** A senderless message may still be an automation run, identified on the body. */
export type BotChatSender =
  | AgentMessageSource
  | 'bot-created'
  | 'card-answer'
  | { kind: 'took-over'; tookOver: TookOverNotice }

export type Delivered = {
  sessionId: string
  outcome: StructuredSessionTurnOutcome
  fingerprint: string
}

/** Sends one bot chat turn into `sessionId`, as the sender `from` names. */
export const deliver = async (
  host: Pick<BotChatHost, 'deps'>,
  /** Sends the turn; the lock is released once it is admitted. */
  turnHost: StructuredAgentTurnHost,
  botId: string,
  sessionId: string,
  text: string,
  from?: BotChatSender,
  run?: BotRunFields
): Promise<Delivered> => {
  const sender =
    from === 'bot-created' || from === 'card-answer'
      ? { origin: from }
      : from?.kind === 'took-over'
        ? { origin: 'took-over' as const, tookOver: from.tookOver }
        : from
          ? { from }
          : {}
  const body = { ...botMessageBody(text, run), ...sender }
  const operationId = run?.messageId ?? mintAgentSessionOperationId(Date.now())
  const record = host.deps.store.requireWritableRecord(sessionId)
  const destination = botRunDestination(run)
  const assertWanted = (): void => {
    assertBotRunWanted(run)
    if (destination) {
      assertBotRunDestination(
        host.deps.store.requireWritableRecord(sessionId),
        destination,
        destination.codexProviderId ? (host.deps.codexProviderSettings?.() ?? {}) : undefined
      )
    }
  }
  assertWanted()
  const outcome = await sendAgentTurn({
    kind: 'structured-session',
    host: turnHost,
    sessionId,
    callerKey: `bot-chat:${botId}`,
    turn: {
      body,
      ...(from || body.origin || body.memorySource ? {} : { personsMessage: true }),
      operationId,
      expectedRuntimeFence: record.lease.runtimeFence,
      delivery: 'queue',
      // Asked again once a mutation queued ahead of it lets the send run.
      ...(run?.beforeDelivery || destination
        ? { beforeRun: assertWanted, admitting: assertWanted }
        : {}),
      ...botRunAdmission(run, assertWanted, sessionId, operationId, body)
    }
  })
  return { sessionId, outcome, fingerprint: agentSessionSendBodyFingerprint(sessionId, body) }
}
