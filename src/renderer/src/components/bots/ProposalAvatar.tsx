import { BotAvatarTile } from './BotAvatar'
import { BOT_MASCOT_URLS } from './bot-mascots'
import { isBotMascotId } from '../../../../shared/bot-avatar'
import { botInitial } from '../../../../shared/bots/bot-avatar-fallback'
import type { BotProposal } from '../../../../shared/bots/bot-proposal'

/** A proposed bot's picture: its mascot, else its initial. Also drawn on Bot templates' suggestions. */
export function ProposalAvatar({
  proposal,
  className = 'mt-0.5 size-8 rounded-lg'
}: {
  proposal: BotProposal
  className?: string
}): React.JSX.Element {
  const src =
    proposal.mascot && isBotMascotId(proposal.mascot) ? BOT_MASCOT_URLS[proposal.mascot] : null
  return <BotAvatarTile src={src} fallback={botInitial(proposal.name)} className={className} />
}
