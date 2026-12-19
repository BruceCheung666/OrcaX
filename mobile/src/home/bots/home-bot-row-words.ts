import type { Translate } from '../../i18n/mobile-i18n'

export function waitsLine(
  waits: {
    asks: number
    workers: number
    items: number
  },
  t: Translate
): string {
  return [
    waits.asks > 0
      ? t('home.bots.waits.questions', '{{count}} questions', {
          count: waits.asks,
          defaultValue_one: '{{count}} question'
        })
      : null,
    waits.workers > 0
      ? t('home.bots.waits.workers', '{{count}} workers', {
          count: waits.workers,
          defaultValue_one: '{{count}} worker'
        })
      : null,
    waits.items > 0
      ? t('home.bots.waits.items', '{{count}} items', {
          count: waits.items,
          defaultValue_one: '{{count}} item'
        })
      : null
  ]
    .filter(Boolean)
    .join(' · ')
}
