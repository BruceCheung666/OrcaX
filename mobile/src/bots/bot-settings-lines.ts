// The one-line state under a Settings row; Look around and Memory upkeep share the desktop's lines.
import type { BotLookAround } from '../../../src/shared/bots/bot-look-around'
import {
  botLookAroundLine,
  botTidyUpLine,
  type BotSettingsLineWords
} from '../../../src/shared/bots/bot-settings-row-lines'
import { formatTidyUpTime, type BotTidyUp } from '../../../src/shared/bots/bot-tidy-up'
import type { Translate } from '../i18n/mobile-i18n'

function lineWords(t: Translate, intlLocale: string): BotSettingsLineWords {
  return { t, format: (at, options) => new Intl.DateTimeFormat(intlLocale, options).format(at) }
}

/** "Twice a day, 8 AM and 1 PM · last looked 1:02 PM". */
export function lookAroundLine(
  setting: BotLookAround,
  lastLookedAt: number | undefined,
  t: Translate,
  intlLocale: string
): string {
  return botLookAroundLine(setting, lastLookedAt, lineWords(t, intlLocale))
}

/** "Every day after 3:00 AM · last tidied today". */
export function tidyUpLine(
  setting: BotTidyUp,
  lastTidiedAt: number | undefined,
  t: Translate,
  intlLocale: string
): string {
  const words = lineWords(t, intlLocale)
  return botTidyUpLine(setting, lastTidiedAt, {
    ...words,
    tidyEvery: (current) => {
      const time = formatTidyUpTime(current.at, (date, options) =>
        words.format(date.getTime(), options)
      )
      return current.every === 'night'
        ? t('bots.settings.tidyEveryDayLine', 'Every day after {{time}}', { time })
        : t('bots.settings.tidyEveryWeekLine', 'Every 7 days after {{time}}', { time })
    }
  })
}
