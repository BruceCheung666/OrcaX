import { targetBotLinkItem } from '@/lib/agent-session/open/bot-link-item-target'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { findBotByWorkspace } from '@/components/bots/bot-workspace'
import { readBots } from '@/lib/bot-catalog'
import { routeBotOpen } from '@/lib/workspace/ownership/route-bot-open'
import type { BotDeepLinkOutcome } from '../../../../shared/bot-deep-link'
import { openBotLinkHome, openBotLinkItem } from '@/lib/bot-link-open'
import { logBotDeepLinkOutcome, logBotDeepLinkReceived } from '@/lib/bot-link-open-feedback'
import { botHostTarget } from '@/lib/bot-hosts'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'

export function openBotLink(outcome: BotDeepLinkOutcome): void {
  if (outcome.kind === 'chat' || outcome.kind === 'home' || outcome.kind === 'bot-item') {
    logBotDeepLinkReceived({
      kind: outcome.kind,
      ...('botId' in outcome ? { botId: outcome.botId } : {}),
      ...(outcome.kind === 'bot-item' ? { botItem: outcome.botItem } : {})
    })
  }
  if (outcome.kind === 'chat') {
    // The chat path every session list uses: it reveals a closed tab and explains its own failures.
    // Main found the link in this app's own store, so the chat is this app's, whatever is selected.
    const { workspaceId, sessionId, itemId } = outcome
    const bot = findBotByWorkspace(readBots(), workspaceId, LOCAL_EXECUTION_HOST_ID)
    if (
      bot &&
      routeBotOpen(bot, { kind: 'chat', sessionId, ...(itemId ? { itemId } : {}) }, (ok) =>
        logBotDeepLinkOutcome('chat', ok ? 'routed' : 'failed', { sessionId })
      )
    ) {
      return
    }
    targetBotLinkItem(sessionId, outcome.itemId)
    void activateAiVaultStructuredSession(
      { structuredSession: { workspaceId, sessionId } },
      undefined,
      botHostTarget(LOCAL_EXECUTION_HOST_ID)
    ).then(
      (opened) => logBotDeepLinkOutcome('chat', opened ? 'opened' : 'failed', { sessionId }),
      (error: unknown) => logBotDeepLinkOutcome('chat', 'failed', { sessionId }, error)
    )
  } else if (outcome.kind === 'home') {
    void openBotLinkHome(outcome.botId, outcome.conversation ?? null)
  } else if (outcome.kind === 'bot-item') {
    void openBotLinkItem(outcome.botId, outcome.botItem)
  } else if (outcome.kind === 'missing') {
    toast.info(translate('bots.deepLink.missing', "That conversation isn't open on this computer."))
  }
}
