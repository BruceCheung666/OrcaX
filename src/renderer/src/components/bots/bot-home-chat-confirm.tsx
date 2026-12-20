import { useCallback } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { translate } from '@/i18n/i18n'
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import { botDestinationLabel } from './bot-presentation'

/** Another agent can't carry the conversation, so a switch starts the Home Chat fresh. */
export function useConfirmBotAgentSwitch(): (
  bot: Pick<Bot, 'name' | 'agent'>,
  next: BotAgent,
  codexProviderId?: string
) => Promise<boolean> {
  const confirm = useConfirmationDialog()
  return useCallback(
    (bot, next, codexProviderId) => {
      const agent = botDestinationLabel({ agent: next, codexProviderId })
      const providerSwitch = bot.agent === 'codex-third-party' || next === 'codex-third-party'
      return confirm({
        title: translate('bots.agentSwitch.title', 'Switch {{name}} to {{agent}}?', {
          name: bot.name,
          agent
        }),
        description: providerSwitch
          ? translate(
              'bots.agentSwitch.providerDescription',
              'New chats with {{name}} will use {{agent}}. Existing chats and automations keep their saved providers.',
              { name: bot.name, agent }
            )
          : translate(
              'bots.agentSwitch.description',
              "{{name}}'s Home Chat starts fresh on {{agent}}. The current conversation stays in history.",
              { name: bot.name, agent }
            ),
        details: providerSwitch ? undefined : (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              {translate('bots.agentSwitch.kept', 'Kept: soul, memory, automations, connectors')}
            </li>
            <li>{translate('bots.agentSwitch.notKept', 'Not kept: the current conversation')}</li>
          </ul>
        ),
        confirmLabel: translate('bots.agentSwitch.action', 'Switch to {{agent}}', { agent }),
        // A tab in the bot's agent picker switches agents with the picker still open.
        aboveMenus: true
      })
    },
    [confirm]
  )
}
