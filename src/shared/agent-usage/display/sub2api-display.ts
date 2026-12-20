import type {
  Sub2ApiFailure,
  Sub2ApiLimit,
  Sub2ApiPeriod,
  Sub2ApiReading,
  Sub2ApiUsage
} from '../rate-limits/sub2api-usage'
import type { UsageCopyTranslate } from '../status-copy/usage-copy-translate'
import { formatCurrencyAmount } from './currency-format'

export function sub2ApiAmount(amount: number | null): string {
  if (amount === null) {
    return '—'
  }
  if (amount !== 0 && Math.abs(amount) < 0.01) {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'USD',
      maximumSignificantDigits: 3
    }).format(amount)
  }
  return formatCurrencyAmount(amount, 'USD')
}

export function sub2ApiFailureLabel(failure: Sub2ApiFailure, t: UsageCopyTranslate): string {
  switch (failure) {
    case 'authentication':
      return t('sub2api.auth', 'API key rejected. Check or replace it.')
    case 'forbidden':
      return t('sub2api.forbidden', 'Access denied. Check the key and site permissions.')
    case 'rate-limited':
      return t('sub2api.throttled', 'Too many requests. Try again later.')
    case 'server':
      return t('sub2api.server', 'The service returned a server error.')
    case 'network':
      return t('sub2api.network', 'Could not connect. Check the address and network.')
    case 'timeout':
      return t('sub2api.timeout', 'The request timed out.')
    case 'endpoint':
      return t('sub2api.endpoint', 'Usage endpoint unavailable. Check the service address.')
    case 'redirect':
      return t('sub2api.redirect', 'Redirect blocked. Enter the final service address.')
    case 'parse':
      return t('sub2api.parse', 'The response did not contain valid Sub2API usage data.')
    case 'storage':
      return t(
        'sub2api.storage',
        'Cannot access encrypted accounts. Check secure storage on the host.'
      )
  }
}

export function sub2ApiPeriodLabel(period: Sub2ApiPeriod, t: UsageCopyTranslate): string {
  switch (period) {
    case 'quota':
      return t('sub2api.quota', 'Key quota')
    case 'daily':
      return t('sub2api.daily', 'Daily')
    case 'weekly':
      return t('sub2api.weekly', 'Weekly')
    case 'monthly':
      return t('sub2api.monthly', 'Monthly')
    case '5h':
      return t('sub2api.hours', '5 hours')
    case '1d':
      return t('sub2api.day', '1 day')
    case '7d':
      return t('sub2api.days', '7 days')
  }
}

export function sub2ApiStatus(
  usage: Sub2ApiUsage,
  t: UsageCopyTranslate,
  now = Date.now()
): string | null {
  if (usage.status === 'expired' || (usage.expiresAt !== null && usage.expiresAt <= now)) {
    return t('sub2api.expired', 'Expired')
  }
  if (usage.status === 'exhausted') {
    return t('sub2api.exhausted', 'Exhausted')
  }
  if (usage.status === 'missing') {
    return t('sub2api.missing', 'No limits reported')
  }
  return null
}

export function sub2ApiLimitText(limit: Sub2ApiLimit, t: UsageCopyTranslate): string {
  const used = sub2ApiAmount(limit.used)
  if (limit.unlimited && limit.used === null) {
    return t('sub2api.unlimited', 'Unlimited')
  }
  if (limit.unlimited) {
    return t('sub2api.uncapped', '{{used}} used · Unlimited', { used })
  }
  if (limit.limit === null && limit.used === null) {
    return t('sub2api.notReported', 'Not reported')
  }
  if (limit.limit === null) {
    return t('sub2api.unknownLimit', '{{used}} used · Limit not reported', { used })
  }
  if (limit.used === null) {
    return t('sub2api.unknownUsage', '{{limit}} limit · Usage not reported', {
      limit: sub2ApiAmount(limit.limit)
    })
  }
  return t('sub2api.breakdown', '{{used}} of {{total}} used · {{remaining}} left', {
    used,
    total: sub2ApiAmount(limit.limit),
    remaining: sub2ApiAmount(limit.remaining)
  })
}

export function sub2ApiKindLabel(kind: Sub2ApiUsage['kind'], t: UsageCopyTranslate): string {
  if (kind === 'wallet') {
    return t('sub2api.wallet', 'Wallet balance')
  }
  if (kind === 'key') {
    return t('sub2api.key', 'API key')
  }
  return t('sub2api.subscription', 'Subscription')
}

export function sub2ApiBalance(usage: Sub2ApiUsage, t: UsageCopyTranslate): string {
  if (usage.unlimited) {
    return t('sub2api.unlimited', 'Unlimited')
  }
  if (usage.remaining !== null) {
    return sub2ApiAmount(usage.remaining)
  }
  return ''
}

export function sub2ApiReadingLabel(reading: Sub2ApiReading, t: UsageCopyTranslate): string {
  if (reading.failure) {
    return t('sub2api.failed', 'Refresh failed')
  }
  const usage = reading.usage
  if (!usage) {
    return reading.fetching ? '···' : '—'
  }
  const status = sub2ApiStatus(usage, t)
  if (status) {
    return status
  }
  const balance = sub2ApiBalance(usage, t)
  if (balance) {
    return balance
  }
  const remaining = usage.limits.flatMap((row) => (row.remaining === null ? [] : [row.remaining]))
  return remaining.length ? sub2ApiAmount(Math.min(...remaining)) : '—'
}

export function sub2ApiSummary(readings: Sub2ApiReading[], t: UsageCopyTranslate): string {
  if (!readings.length) {
    return ''
  }
  if (readings.length === 1) {
    return sub2ApiReadingLabel(readings[0], t)
  }
  const alerts = readings.filter((r) => r.failure || (r.usage && sub2ApiStatus(r.usage, t))).length
  return alerts
    ? t('sub2api.alerts', '{{alerts}} of {{total}} flagged', { total: readings.length, alerts })
    : t('sub2api.count', '{{total}} accounts', { total: readings.length })
}
