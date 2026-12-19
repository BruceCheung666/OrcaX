import {
  GOOGLE_EVENT_SOURCES,
  type GoogleEventSource
} from '../../shared/automation-google-triggers'
import type { BotConnectors } from '../../shared/bot-event-sources'
import { quoteCliCommandArgument } from '../arguments/shell-command-quote'
import { RuntimeClientError } from '../runtime/connection/types'
import { GOOGLE_TRIGGER_OPTIONS } from '../google/google-event-trigger-spec'

export function offeredEventSources(only?: GoogleEventSource): readonly GoogleEventSource[] {
  return only ? [only] : GOOGLE_EVENT_SOURCES
}

export function formatAutomationTriggerOptions(
  only?: GoogleEventSource,
  bot?: BotConnectors
): string {
  if (bot && !bot.google) {
    return `Google is off for ${bot.name}. Its owner can enable it with \`orcax google bot ${quoteCliCommandArgument(bot.name)} --on\`.`
  }
  return offeredEventSources(only)
    .map((source) => GOOGLE_TRIGGER_OPTIONS[source])
    .join('\n\n')
}

export function parseAutomationEventSource(raw: string | undefined): GoogleEventSource | undefined {
  if (raw === undefined) {
    return undefined
  }
  const source = GOOGLE_EVENT_SOURCES.find((entry) => entry === raw)
  if (!source) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--source must be one of ${GOOGLE_EVENT_SOURCES.join(', ')}`
    )
  }
  return source
}
