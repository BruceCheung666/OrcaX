import {
  botAccountShare,
  withBotShareAnswer,
  withBotShareResolved,
  type BotShareAnswer
} from '../../shared/bots/bot-team-shares'
import type { ConnectorDelivery } from '../../shared/connectors/connector-cloud-contract'
import type { Bot } from '../../shared/bot-types'
import type { BotHostUpdates } from '../../shared/rpc-contract/bots-params'

type ShareResolved = Extract<ConnectorDelivery, { kind: 'share_resolved' }>
type SharedBotsEditor = {
  list: () => readonly Pick<Bot, 'id' | 'shares'>[]
  // BotController.update: the edit reads the bot as saved, inside its write queue.
  update: (
    botId: string,
    edit: (saved: Pick<Bot, 'shares'>) => Pick<BotHostUpdates, 'shares'>
  ) => Promise<unknown>
}

/** Rewrites the invite as the account; false once it was removed or is another email's. */
export async function resolveBotShareInvite(
  bots: SharedBotsEditor,
  delivery: ShareResolved
): Promise<boolean> {
  const bot = bots.list().find((entry) => entry.id === delivery.botId)
  const shares = bot?.shares ?? []
  const next = bot ? withBotShareResolved(shares, delivery) : null
  if (!bot || next === null) {
    return false
  }
  if (next === shares) {
    return true
  }
  let resolved = false
  // Applied again to the list as saved, so a removal that landed meanwhile wins.
  await bots.update(bot.id, (saved) => {
    const latest = withBotShareResolved(saved.shares ?? [], delivery)
    resolved = latest !== null
    return latest && latest !== saved.shares ? { shares: [...latest] } : {}
  })
  return resolved
}

/** Marks the teammate's answer on the owner's list (the Share dialog shows it); false once the share
 *  isn't theirs. A decline notifies no one. */
export async function answerBotShare(
  bots: SharedBotsEditor,
  answer: BotShareAnswer & { botId: string },
  at: number
): Promise<boolean> {
  if (
    !botAccountShare(
      bots.list().find((bot) => bot.id === answer.botId)?.shares,
      answer.shareId,
      answer.accountId
    )
  ) {
    return false
  }
  await bots.update(answer.botId, (saved) => {
    const next = withBotShareAnswer(saved.shares ?? [], answer, at)
    return next !== saved.shares ? { shares: [...next] } : {}
  })
  return true
}
