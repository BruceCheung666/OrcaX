import type { Bot } from '../../../../shared/bot-types'

/** Keep local integrations and their access lists when retiring hosted grants. */
export function localBotRecord(bot: Bot & { sharePeopleOrder?: unknown }): Bot {
  if (
    !bot.slack &&
    !bot.linear &&
    !bot.github &&
    !bot.slackApps &&
    !bot.linearWorkspaces &&
    !bot.discordServers &&
    bot.slackMirror === undefined &&
    !bot.shares &&
    !bot.sharePeopleOrder &&
    !bot.sharedFrom
  ) {
    return bot
  }
  const {
    shares: _shares,
    sharePeopleOrder: _order,
    sharedFrom: _origin,
    slackApps: _slack,
    slackMirror: _mirror,
    linearWorkspaces: _linear,
    discordServers: _discord,
    ...local
  } = bot
  return { ...local, slack: null, linear: null, github: null }
}
