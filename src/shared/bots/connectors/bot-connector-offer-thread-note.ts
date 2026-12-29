import {
  conversationPlaceText,
  type ExternalConversationLink
} from '../../connectors/external-conversation-link'
import { CONNECTOR_OFFER_NAMES, addAccessWhat, type ConnectorOffer } from './bot-connector-offer'

type ThreadLink = Pick<ExternalConversationLink, 'source' | 'bot' | 'place'>

/** What the card does beyond the offer itself: Google's Connected card adds another account. */
export type ConnectorOfferCardKind = { googleAnotherAccount?: boolean }

/** Slack replies quote this single line verbatim. Keep user-supplied workspace names out. */
export function connectorOfferOpenLine(
  offer: ConnectorOffer,
  kind: ConnectorOfferCardKind = {}
): string {
  if (offer.signIn || offer.source === 'webhook') {
    return 'Open OrcaX to sign in to OrcaX Cloud.'
  }
  if (offer.source === 'google' && kind.googleAnotherAccount) {
    return 'Open OrcaX to add another Google account.'
  }
  if (offer.addAccess && offer.source !== 'google') {
    return `Open OrcaX to add ${addAccessWhat(offer.source)}.`
  }
  return `Open OrcaX to connect ${CONNECTOR_OFFER_NAMES[offer.source]}.`
}

/** Only the bot linked to this conversation may relay its card instructions there. */
export function connectorOfferThreadNote(
  botId: string,
  link: ThreadLink | null | undefined,
  offer: ConnectorOffer,
  kind: ConnectorOfferCardKind = {}
): string | null {
  if (!link || link.bot?.botId !== botId) {
    return null
  }
  const shown = `The card shows only in OrcaX, not in ${conversationPlaceText(link)}, so don't say it is there. Your final message goes there.`
  if (link.source === 'slack') {
    return `${shown} End it with this line, word for word and in English even if the rest is in another language, and put no table in that message: "${connectorOfferOpenLine(offer, kind)}" Do not write a link yourself.`
  }
  const linear =
    link.source === 'linear'
      ? " Linear's agent session on the issue shows Open in OrcaX, which opens this chat."
      : ''
  return `${shown} Say in it that the card is waiting in OrcaX.${linear}`
}
