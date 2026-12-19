import { randomUUID } from 'node:crypto'
import type { Bot } from '../../../../shared/bot-types'
import {
  connectorOfferBody,
  type ConnectorOffer
} from '../../../../shared/bots/bot-connector-offer'
import { refuseBotGroupRoomCard } from '../../../bots/bot-group-session-access'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { InvalidArgumentError } from '../core'
import { orcaSignInServer } from '../../../bots/orca-sign-in-server'
import {
  connectorOfferThreadNote,
  type ConnectorOfferCardKind
} from '../../../../shared/bots/bot-connector-offer-thread-note'
import { findLinksForSession } from '../../../external-conversations/external-conversation-links'
import { runtimeChatHost } from '../../../external-conversations/external-conversation-chat'
import { CONNECTOR_OFFER_NO_DIRECTIONS } from '../../../../shared/bots/connector-offer-directions'

/** Puts the Connect card in the asking chat; false when the chat changed before it was written. */
export async function postConnectorOffer(
  callerSessionId: string,
  bot: Pick<Bot, 'name'>,
  offer: ConnectorOffer,
  runtime: Pick<OrcaRuntimeService, 'servesWithoutWindow'>
): Promise<boolean> {
  refuseBotGroupRoomCard(callerSessionId)
  const host = getStructuredAgentSessionHost()
  // Null for a session this host doesn't run.
  const destination = await host?.captureAgentStartDestination(callerSessionId)
  if (!host || !destination) {
    throw new InvalidArgumentError('Run this from your chat in Orca.')
  }
  return host.appendAgentStart(
    destination,
    {
      body: connectorOfferBody(offer, bot.name, orcaSignInServer(runtime)),
      messageId: `connector-offer:${randomUUID()}`
    },
    Date.now()
  )
}

export const CONNECTOR_OFFER_NOT_SHOWN =
  'No card was shown: this chat changed while Orca was adding it. Run the same command again.'

export async function offerConnectorCard(
  runtime: Pick<
    OrcaRuntimeService,
    | 'servesWithoutWindow'
    | 'requireStore'
    | 'getExternalConversationSeam'
    | 'ensureStructuredAgentSessionHost'
  >,
  callerSessionId: string,
  bot: Pick<Bot, 'id' | 'name'>,
  offer: ConnectorOffer,
  message: string,
  kind: ConnectorOfferCardKind = {}
): Promise<{ shown: boolean; message: string }> {
  if (!(await postConnectorOffer(callerSessionId, bot, offer, runtime))) {
    return { shown: false, message: CONNECTOR_OFFER_NOT_SHOWN }
  }
  const note = connectorOfferThreadNote(
    bot.id,
    answeredThread(runtime, callerSessionId, bot),
    offer,
    kind
  )
  return {
    shown: true,
    message: note ? `${message.replace(CONNECTOR_OFFER_NO_DIRECTIONS, '')} ${note}` : message
  }
}

/** The bot's thread this turn answers, as its workers' reports go there; null for a turn in Orca. */
function answeredThread(
  runtime: Pick<
    OrcaRuntimeService,
    'requireStore' | 'getExternalConversationSeam' | 'ensureStructuredAgentSessionHost'
  >,
  sessionId: string,
  bot: Pick<Bot, 'id'>
) {
  try {
    const seam = runtime.getExternalConversationSeam()
    if (!seam?.conversationTurn(runtimeChatHost(runtime), sessionId)) {
      return null
    }
    return (
      findLinksForSession(runtime.requireStore(), sessionId).find(
        (entry) => entry.link.bot?.botId === bot.id
      )?.link ?? null
    )
  } catch {
    // No store yet: the card is posted, so answer without the note rather than fail the offer.
    return null
  }
}
