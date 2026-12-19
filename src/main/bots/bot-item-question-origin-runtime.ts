// Runtime wiring for Slack item-ask answer admission, and legacy press handling.
import { orcaCloudNeedsSignIn } from '../../shared/bots/host-orca-sign-in'
import type { ConnectorActionResponse } from '../../shared/connector-action-contract'
import {
  postConnectorAction,
  type ConnectorActionRequest
} from '../connector-cloud/connector-actions'
import type { ConnectorResult } from '../connector-cloud/connector-cloud-request'
import type { ConnectorReplyBody } from '../connector-cloud/connector-replies'
import { findLinkForSession } from '../external-conversations/external-conversation-links'
import { writeStructuredAgentSessionOrcaNote } from '../native-chat/agent-session-wire/structured-agent-session-orca-note'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { botChatTakingMail } from '../runtime/rpc/methods/bots-chats'
import { requireStructuredHost } from './bot-chat-session'
import type { OriginThread } from './bot-item-question-origin-card'
import { botMailSession } from './bot-mail-chat'

const ORIGIN_ACT_TIMEOUT_MS = 30_000

export type BotItemOriginRuntimeDeps = {
  enabled?: boolean | (() => boolean)
  linkOfChat: (botId: string, chatId: string) => Promise<OriginThread | null>
  runningTurn: (thread: OriginThread) => number | null
  cloudFeatures: () => ReadonlySet<string> | null
  act: (
    request: ConnectorActionRequest,
    proceed: () => boolean
  ) => Promise<ConnectorResult<ConnectorActionResponse>> | null
  reply: (
    body: ConnectorReplyBody,
    proceed: () => boolean
  ) => Promise<ConnectorResult<unknown>> | null
  signedOut: () => boolean
  note: (botId: string, chatId: string, noteId: string, text: string) => Promise<unknown>
  now?: () => number
}

export function runtimeBotItemQuestionOrigin(
  runtime: OrcaRuntimeService
): BotItemOriginRuntimeDeps {
  return {
    enabled: false,
    linkOfChat: async (botId, chatId) => {
      const bot = runtime.bots.list().find((entry) => entry.id === botId)
      const live = bot ? await botChatTakingMail(runtime, bot, chatId) : null
      const store = runtime.requireStore()
      return live ? (findLinkForSession(store, live.sessionId)?.link ?? null) : null
    },
    runningTurn: (thread) =>
      runtime.getExternalConversationSeam()?.replyTarget(thread.paneKey)?.turnId ?? null,
    cloudFeatures: () => runtime.getConnectorCloud()?.cloudFeatures() ?? null,
    act: (request, proceed) => {
      const cloud = runtime.getConnectorCloud()
      return cloud
        ? postConnectorAction(
            cloud,
            request,
            AbortSignal.timeout(ORIGIN_ACT_TIMEOUT_MS),
            Math.random,
            proceed
          )
        : null
    },
    reply: (body, proceed) => runtime.getConnectorCloud()?.reply(body, proceed) ?? null,
    signedOut: () => orcaCloudNeedsSignIn(runtime.getConnectorCloud()?.status()),
    note: async (botId, chatId, noteId, text) => {
      const bot = runtime.bots.list().find((entry) => entry.id === botId)
      if (bot) {
        await writeStructuredAgentSessionOrcaNote(
          await requireStructuredHost(runtime),
          await botMailSession(runtime, bot, chatId),
          noteId,
          { kind: 'status', text }
        )
      }
    }
  }
}
