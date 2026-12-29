import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import {
  agentDestinationKey,
  THIRD_PARTY_CODEX
} from '#shared/agent-launch/catalog/agent-destination'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { BotNewChatAgent } from '../../../../../shared/bots/settings/bot-agent-choices'
import { chatUnavailableLabel } from '../../agent/launch-menu/agent-menu-row-presentation'
import {
  BOT_CHAT_OPTION_ID_PREFIX,
  buildTabAgentLaunchOptions,
  type TabAgentLaunchOption
} from '../../tab-bar/create-entry/tab-agent-launch-options'
import { botAgentLabel } from '../core/bot-presentation'

function searchAliases(label: string): string[] {
  const normalized = label.trim().toLowerCase()
  return [normalized, normalized.replace(/[\s_-]+/g, '')]
}

/** A bot home's side chats as + menu search results, so typing an agent's name finds the side chat
 *  on it as typing it finds the agent in any other workspace. */
export function buildBotNewChatSearchOptions(
  bot: Bot,
  agents: readonly BotNewChatAgent[],
  commandOverrides: Partial<Record<TuiAgent, string>> = {},
  t: Translate = translate
): TabAgentLaunchOption[] {
  const sideChatAliases = searchAliases(t('bots.sideChats', 'Side chats'))
  return agents.map(
    ({ agent, unavailable, codexProviderId, codexProviderName }): TabAgentLaunchOption => {
      const provider = codexProviderName ?? codexProviderId
      const label = provider ? `${botAgentLabel(agent)} · ${provider}` : botAgentLabel(agent)
      const reason =
        unavailable ?? (agent === THIRD_PARTY_CODEX && !codexProviderId ? 'not-on-host' : undefined)
      // The agent's own names and command, as in other workspaces, plus the section's words.
      const agentAliases = buildTabAgentLaunchOptions([agent], commandOverrides)[0]?.aliases ?? []
      return {
        agent,
        ...(codexProviderId ? { codexProviderId } : {}),
        id: `${BOT_CHAT_OPTION_ID_PREFIX}${agentDestinationKey(agent, codexProviderId)}`,
        label,
        aliases: [
          ...new Set([
            ...agentAliases,
            ...searchAliases(label),
            ...(provider ? searchAliases(provider) : []),
            ...(codexProviderId ? searchAliases(codexProviderId) : []),
            ...sideChatAliases
          ])
        ],
        ...(reason ? { disabled: true, reason: chatUnavailableLabel(reason, t) } : {}),
        botChat: { bot, agent }
      }
    }
  )
}
