import { getIntlLocale, translate } from '@/i18n/i18n'
import type { Bot } from '../../../../../shared/bot-types'
import {
  automationUnheardSources,
  cloudEventRules,
  type BotConnectors
} from '../../../../../shared/bot-event-sources'
import { CONNECTOR_SOURCE_NAMES } from '../../../../../shared/connectors/external-conversation-link'
import {
  hasAutomationSchedule,
  isConnectorSource
} from '../../../../../shared/automation-event-triggers'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

type ListedBot = BotConnectors & Pick<Bot, 'id'> & { hostId?: ExecutionHostId }

export function automationWontFire<B extends ListedBot>(
  automation: Parameters<typeof automationUnheardSources>[0],
  bots: readonly B[]
): { bot: B; label: string; needsConnector: boolean } | null {
  const owner = bots.find((entry) => entry.id === automation.bot?.botId)
  if (owner && cloudEventRules(automation.on ?? []).length > 0) {
    const label = hasAutomationSchedule(automation)
      ? translate(
          'automations.webhooksOffScheduled',
          'Runs only on its schedule. Hosted events are unavailable.'
        )
      : translate('automations.webhooksOff', 'Hosted events are unavailable.')
    return { bot: owner, label, needsConnector: false }
  }
  const unheard = automationUnheardSources(automation, bots)
  if (!unheard) {
    return null
  }
  const { sources, scheduled } = unheard
  // The caller's own bot, not the copy carrying the host's word.
  const bot = bots.find((entry) => entry.id === unheard.bot.id) ?? unheard.bot
  // Gmail and Calendar both come through the bot's one Google switch.
  const names = [
    ...new Set(
      sources.flatMap((source) =>
        isConnectorSource(source)
          ? [CONNECTOR_SOURCE_NAMES[source]]
          : source === 'webhook'
            ? []
            : ['Google']
      )
    )
  ]
  if (names.length === 0) {
    return null
  }
  const connectors = new Intl.ListFormat(getIntlLocale(), { type: 'disjunction' }).format(names)
  // A schedule still runs it; only its events are lost.
  const label = scheduled
    ? translate(
        'automations.eventsWontFire',
        'Runs on its schedule only: needs the {{connectors}} connector',
        { connectors }
      )
    : translate('automations.wontFire', 'Won’t run: needs the {{connectors}} connector', {
        connectors
      })
  return { bot, label, needsConnector: true }
}
