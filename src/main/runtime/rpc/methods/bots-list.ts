import { SHARE_SCOPED } from '../../../../shared/bots/bot-share-rpc-methods'
import { botShareScopeOf } from '../../../bots/team-share/bot-share-chats'
import { botShareScopedView } from '../../../bots/team-share/bot-share-scoped-view'
import { defineMethod } from '../core'
import { itemsSeenForViewer, itemsViewerOf } from './bots-items-owner-person'
import { listedBotsFacts, listedNeedsYouFacts, needsLegacyBotCounts } from './bots-list-facts'
import { normalizeBotSidebarView } from '../../../../shared/bots/bot-sidebar-view'

export const BOT_LIST_METHOD = defineMethod({
  name: 'bots.list',
  permission: 'workspace',
  share: SHARE_SCOPED,
  params: null,
  handler: async (_params, context) => {
    const { runtime } = context
    const listing = runtime.bots.listing()
    const share = botShareScopedView(context)
    const scope = botShareScopeOf(context)
    const legacy = needsLegacyBotCounts(context)
    if (share && scope) {
      // None of this host's own state; the teammate's own Needs you count.
      return {
        bots: share['bots.list'](listing.bots),
        botsEnabled: listing.botsEnabled,
        ...(await listedNeedsYouFacts(runtime, { legacy, teammate: scope }))
      }
    }
    const viewer = itemsViewerOf(context)
    return {
      ...listing,
      // An empty map, not an absent one, says this host keeps item marks: clients tell it from an older host.
      bots: listing.bots.map((bot) => ({
        ...bot,
        itemsSeen: itemsSeenForViewer(viewer, bot),
        itemActivityMarks: bot.itemActivityMarks ?? {}
      })),
      // The host's Bot options, so a phone lists its bots as this sidebar does.
      botSidebarView: normalizeBotSidebarView(runtime.getUIState().botSidebarView),
      ...(listing.bots.length > 0 ? await listedBotsFacts(runtime, legacy) : {}),
      threadReplies: false,
      githubEvents2: false,
      githubWorkflows: false,
      githubCiFinished: false
    }
  }
})
