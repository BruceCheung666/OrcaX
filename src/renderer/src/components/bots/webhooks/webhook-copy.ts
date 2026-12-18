import { translate } from '@/i18n/i18n'
import { botResultsPlace } from '../../../../../shared/automation-bot-target'
import type { AutomationBotResultsTo } from '../../../../../shared/automations/automation-definition'
export function webhookResultsTo(resultsTo: AutomationBotResultsTo): string {
  if (resultsTo === 'chat') {
    return translate('bots.webhooks.resultsToChat', 'results to Chat')
  }
  if (resultsTo === 'thread') {
    return translate('bots.webhooks.resultsToThread', "results to the event's thread")
  }
  if (resultsTo === 'none') {
    return translate('bots.webhooks.resultsNowhere', 'results not sent')
  }
  return translate('bots.webhooks.resultsToPlace', 'results to {{place}}', {
    place: botResultsPlace(resultsTo)
  })
}
