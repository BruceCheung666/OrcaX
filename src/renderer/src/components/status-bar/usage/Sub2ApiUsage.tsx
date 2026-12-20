import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { DelayedLoadingStatus } from '@/components/ui/DelayedLoadingStatus'
import {
  sub2ApiBalance,
  sub2ApiFailureLabel,
  sub2ApiKindLabel,
  sub2ApiLimitText,
  sub2ApiPeriodLabel,
  sub2ApiReadingLabel,
  sub2ApiStatus
} from '../../../../../shared/agent-usage/display/sub2api-display'
import type {
  Sub2ApiReading,
  Sub2ApiUsage
} from '../../../../../shared/agent-usage/rate-limits/sub2api-usage'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { UsageBar } from './usage-meter'
import { formatUsagePercentageLabel } from './usage-percentage-label'
import { useResetCountdownClock } from './useResetCountdownClock'
import { formatResetsInCaption } from './usage-reset-caption'

export function Sub2ApiUsageDetails({
  usage,
  display
}: {
  usage: Sub2ApiUsage
  display: UsagePercentageDisplay
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const now = useResetCountdownClock([...usage.limits.map((row) => row.resetsAt), usage.expiresAt])
  const status = sub2ApiStatus(usage, t, now)
  const balance = usage.kind === 'key' ? null : sub2ApiBalance(usage, t)
  const date = uiDateTimeFormat({ dateStyle: 'medium', timeStyle: 'short' }, locale)
  return (
    <div className="space-y-2 text-xs tabular-nums">
      {(usage.kind !== 'key' || status || !usage.limits.length) && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <span className="text-muted-foreground">{sub2ApiKindLabel(usage.kind, t)}</span>
          <span className="flex flex-wrap items-baseline gap-x-2">
            {status && (
              <span
                className={
                  usage.status === 'missing' ? 'text-muted-foreground' : 'text-destructive'
                }
              >
                {status}
              </span>
            )}
            {balance && (
              <span className="font-medium">
                {usage.kind === 'wallet' || usage.unlimited
                  ? balance
                  : t('sub2api.left', '{{amount}} left', { amount: balance })}
              </span>
            )}
          </span>
        </div>
      )}
      {usage.limits.map((row) => {
        const reset =
          row.resetsAt !== null && row.resetsAt <= now
            ? t('sub2api.passed', 'Reset time passed. Refresh usage.')
            : formatResetsInCaption(row.resetsAt, now, locale, t)
        return (
          <div className="space-y-1" key={row.period}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-medium">{sub2ApiPeriodLabel(row.period, t)}</span>
              {row.usedPercent !== null && (
                <span>{formatUsagePercentageLabel(row.usedPercent, display, t)}</span>
              )}
            </div>
            {row.usedPercent !== null && (
              <UsageBar
                display={display}
                usedPercent={row.usedPercent}
                className="h-1.5"
                trackClassName="bg-foreground/10"
                tone="health"
              />
            )}
            <div className="flex flex-wrap justify-between gap-x-2 text-muted-foreground">
              <span>{sub2ApiLimitText(row, t)}</span>
              {reset && (
                <span title={row.resetsAt ? date.format(row.resetsAt) : undefined}>{reset}</span>
              )}
            </div>
          </div>
        )
      })}
      {usage.expiresAt !== null && (
        <div className="text-muted-foreground">
          {t('sub2api.expiry', 'Expiry · {{date}}', { date: date.format(usage.expiresAt) })}
        </div>
      )}
    </div>
  )
}

export function Sub2ApiReadingDetails({
  reading,
  display = 'used',
  showName = false
}: {
  reading: Sub2ApiReading
  display?: UsagePercentageDisplay
  showName?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const date = uiDateTimeFormat({ dateStyle: 'medium', timeStyle: 'short' }, locale)
  return (
    <div className="min-w-0 space-y-2 text-xs">
      {showName && <div className="font-medium wrap-anywhere">{reading.name}</div>}
      {reading.fetching && (
        <DelayedLoadingStatus label={t('sub2api.refreshing', 'Refreshing usage…')} />
      )}
      {reading.failure && (
        <div className="space-y-1">
          <div className="text-destructive">{sub2ApiFailureLabel(reading.failure, t)}</div>
          {reading.retryAtMs && (
            <div className="text-muted-foreground">
              {t('sub2api.retry', 'Retry after {{date}}', { date: date.format(reading.retryAtMs) })}
            </div>
          )}
          {reading.usage && (
            <div className="text-muted-foreground">
              {t('sub2api.stale', 'Last successful reading · {{date}}', {
                date: date.format(reading.updatedAt)
              })}
            </div>
          )}
        </div>
      )}
      {reading.usage && <Sub2ApiUsageDetails usage={reading.usage} display={display} />}
      {!reading.usage && !reading.failure && !reading.fetching && (
        <span className="text-muted-foreground">{t('sub2api.unchecked', 'No reading yet')}</span>
      )}
    </div>
  )
}

export function Sub2ApiRosterSummary({
  accounts
}: {
  accounts: Sub2ApiReading[]
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="space-y-1 pl-7 text-xs">
      {accounts.slice(0, 3).map((reading) => (
        <div key={reading.id} className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-muted-foreground">{reading.name}</span>
          <span className="shrink-0 font-medium tabular-nums">
            {sub2ApiReadingLabel(reading, t)}
          </span>
        </div>
      ))}
      {accounts.length > 3 && (
        <span className="text-muted-foreground">
          {t('sub2api.more', '+{{total}} more', { total: accounts.length - 3 })}
        </span>
      )}
    </div>
  )
}
