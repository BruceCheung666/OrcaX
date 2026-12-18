/** connector.* conversation handlers act on this host's seam, regardless of caller. */

import { botReplyRefusal } from '../../../../external-conversations/external-conversation-bots'
import {
  ConnectorPostOwner,
  ConnectorReply,
  ConnectorWakeReplyPlace
} from '../../../../../shared/rpc-contract/connectors/connector-params'
import type { ExternalConversationSeam } from '../../../../external-conversations/external-conversation-seam'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import { defineMethod, InvalidArgumentError } from '../../core'
import { readBotTurnOrigin } from '../orchestration/messaging/bot-turn-origin'
import { wakeReplyPlace } from '../../../../bots/bot-wake-reply-place'
import { sessionCallerOf } from '../../../orchestration/addressing/orchestration-caller-identity'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { botOfSession } from '../../../../bots/bot-session-tabs'
import { botSessionAgent } from '../../../../bots/bot-preamble'
import { botBackgroundCompletionStartsTurn } from '../../../../bots/bot-background-completion-wakeup'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { requireStructuredHost } from '../../../../bots/bot-chat-session'
import {
  localReplyAccount,
  queueLocalReply
} from '../../../../external-conversations/local-connector-replies'
import { wakeReplyDrainers } from '../../../../external-conversations/connector-replies-filled'
import { postToOwner } from '../../../../local-connectors/post-to-owner'
import { sendLocalFiles } from '../../../../local-connectors/outbound-files'
import { namedOrCallerBot } from '../bots-caller-bot'
import { localTextOnlyRefusal } from '../connector-act-error'

export function requireSeam(
  runtime: Pick<OrcaRuntimeService, 'getExternalConversationSeam'>
): ExternalConversationSeam {
  const seam = runtime.getExternalConversationSeam()
  if (!seam) {
    throw new Error('connectors_disabled')
  }
  return seam
}

export const CONNECTOR_METHODS = [
  defineMethod({
    name: 'connector.reply',
    permission: 'workspace',
    share: 'not-shared',
    params: ConnectorReply,
    handler: async (params, context) => {
      const { replyId, text, review, files } = params
      const paneKey = 'paneKey' in params ? params.paneKey : chatPaneKey(params.sessionId)
      const target = requireSeam(context.runtime).replyTarget(paneKey)
      if (!target || !localReplyAccount(target.key)) {
        throw new InvalidArgumentError(
          'Replies require a local Telegram, Feishu / Lark or iMessage conversation.'
        )
      }
      // A bot posts only into the conversation its chat is bound to, as that bot.
      const botRefusal = botReplyRefusal(
        target,
        context.runtime.bots.enabled() ? context.runtime.bots.list() : []
      )
      if (botRefusal) {
        throw new Error(botRefusal)
      }
      if (target.turnId === null) {
        throw new Error('no_current_turn')
      }
      // Line notes need a pull request. The connector's own drainer posts the words, in order
      // with the turn's final message.
      if (review) {
        throw localTextOnlyRefusal(target.key.source)
      }
      const journal = getStructuredAgentSessionHost()?.deps.store.connectorReplies()
      if (files?.length) {
        return sendLocalFiles({
          runtime: context.runtime,
          journal,
          paneKey,
          replyId,
          target: { ...target, turnId: target.turnId },
          text,
          files
        })
      }
      await queueLocalReply(journal, {
        paneKey,
        replyId,
        key: target.key,
        text: text!,
        turnId: target.turnId
      })
      wakeReplyDrainers(context.runtime)
      return { status: 'queued' as const, place: target.place, local: true as const }
    }
  }),
  // `orca orchestration worker-start`: the thread a later turn of its own may tell, if it wants to.
  defineMethod({
    name: 'connector.wakeReplyPlace',
    permission: 'workspace',
    share: 'not-shared',
    params: ConnectorWakeReplyPlace,
    handler: async ({ sessionId }, context) => {
      const { runtime } = context
      const bot = runtime.bots.enabled() ? botOfSession(runtime.bots, sessionId) : null
      // Only the chat itself names where its own turn started.
      if (!bot || sessionCallerOf(context.orchestrationCaller)?.sessionId !== sessionId) {
        return { place: null }
      }
      const seam = runtime.getExternalConversationSeam()
      const target = seam?.replyTarget(chatPaneKey(sessionId)) ?? null
      // The note explains a later turn of its own, so an agent not known to start one gets none.
      const provider =
        getStructuredAgentSessionHost()?.deps?.store.getConversation(sessionId)?.provider
      if (!botBackgroundCompletionStartsTurn(botSessionAgent(bot.agent, provider))) {
        return { place: null }
      }
      const answered = (conversation: { source: string; externalId: string }) =>
        runningTurnAnswersConversation(runtime, sessionId, conversation).catch(() => false)
      const placed = await wakeReplyPlace(bot.id, target, answered, () =>
        readBotTurnOrigin(runtime, runtime.getOrchestrationDb(), sessionId).catch(() => null)
      )
      return placed ?? { place: null }
    }
  }),
  // `orca bot post --to owner`: proactive post to the bot's paired owner DM on a desktop connector.
  defineMethod({
    name: 'connector.postOwner',
    permission: 'workspace',
    share: 'not-shared',
    params: ConnectorPostOwner,
    handler: async (params, context) => {
      const { bot, caller } = namedOrCallerBot(params, context)
      const posted = await postToOwner(context.runtime, {
        botId: bot.id,
        postId: params.postId,
        text: params.text,
        sessionId: caller
      })
      if (!posted.ok) {
        if (posted.reason === 'reply_not_saved') {
          throw new Error('reply_not_saved')
        }
        throw new InvalidArgumentError(posted.message)
      }
      return { status: 'queued' as const, source: posted.target.source, place: posted.target.label }
    }
  })
]

/** Whether the chat's running turn answered a message of `conversation`, checked on the journal
 *  reader (opener first, stopping at the first matching steer); false when no turn runs. */
async function runningTurnAnswersConversation(
  runtime: OrcaRuntimeService,
  sessionId: string,
  conversation: { source: string; externalId: string }
): Promise<boolean> {
  const host = await requireStructuredHost(runtime)
  const turn = host.publishedWork(sessionId)?.activeTurn
  if (!turn) {
    return false
  }
  const reads = await host.journalReads(sessionId)
  return reads.turnAnswersConversation(turn.turnId, conversation)
}
