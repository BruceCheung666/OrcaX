import { useCardBot } from '@/lib/bot-catalog'
import type { ConnectorOffer } from '../../../../shared/bots/bot-connector-offer'
import { NativeChatGoogleOfferCard } from './NativeChatGoogleOfferCard'
export function NativeChatConnectorOfferCard({
  offer,
  messageId,
  fallback
}: {
  offer: ConnectorOffer
  messageId: string
  /** The host's line, for a bot this window doesn't list. */
  fallback: string
}): React.JSX.Element | null {
  // The bot on the host this chat runs on: ids are random per host, so another host's may match.
  const { bot } = useCardBot(offer.botId)
  if (offer.source !== 'google' || offer.signIn) {
    return null
  }
  if (!bot) {
    return <p className="text-sm text-chat-foreground-faint">{fallback}</p>
  }
  return <NativeChatGoogleOfferCard bot={bot} messageId={messageId} />
}
