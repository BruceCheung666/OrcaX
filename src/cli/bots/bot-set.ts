import type { Bot } from '../../shared/bot-types'
import { getRequiredStringFlag } from '../arguments/flags'
import { applyBotAgentSetupEdit, getBotAgentSetupEdit } from '../automations/automation-bot-create'
import { resolveBotAgentEdit } from '../automations/automation-agent-selection'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { callBots, findBot } from './bot'

export const BOT_SET_HANDLERS: Record<string, CommandHandler> = {
  'bot set': async ({ flags, client, json }) => {
    const selector = getRequiredStringFlag(flags, 'bot')
    const requested = getBotAgentSetupEdit(flags)
    if (requested?.kind !== 'set') {
      throw new RuntimeClientError('invalid_argument', 'Pass --agent, --model or --effort.')
    }

    const bot = await findBot(client, selector)
    const edit = await resolveBotAgentEdit(client, flags, requested, bot)
    const setup = edit && applyBotAgentSetupEdit(bot, edit)
    const launch = setup?.launch
    if (
      !setup ||
      (flags.has('model') && launch?.model !== flags.get('model')) ||
      (flags.has('effort') && launch?.options?.effort !== flags.get('effort'))
    ) {
      throw new RuntimeClientError('invalid_argument', 'Invalid launch choice')
    }

    const result = await callBots<{ bot: Bot }>(client, 'bots.update', {
      botId: bot.id,
      updates: {
        ...(requested.agent ? { agent: setup.agent, codexProviderId: setup.codexProviderId } : {}),
        launch: launch ?? null
      }
    })
    printResult(result, json, ({ bot: updated }) => {
      const model = updated.launch?.model ?? 'the default model'
      const effort = updated.launch?.options?.effort
      const effortNote = effort ? ` (effort ${effort})` : ''
      const destination = [updated.agent, updated.codexProviderId].filter(Boolean).join(' · ')
      return `Updated ${updated.name} to use ${destination} · ${model}${effortNote}. Existing chats keep their saved providers.`
    })
  }
}
