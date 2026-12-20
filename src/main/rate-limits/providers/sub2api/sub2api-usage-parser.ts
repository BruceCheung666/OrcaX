import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type {
  Sub2ApiLimit,
  Sub2ApiPeriod,
  Sub2ApiUsage
} from '../../../../shared/agent-usage/rate-limits/sub2api-usage'

const Payload = lazyZodSchema(() => {
  const money = z.number().finite()
  const amount = money.nonnegative().nullish()
  const time = z.iso.datetime({ offset: true }).nullish()
  const quota = z.object({
    limit: amount,
    used: amount,
    remaining: amount,
    unit: z.literal('USD').optional()
  })
  return z.object({
    mode: z.enum(['unrestricted', 'quota_limited']),
    isValid: z.boolean(),
    status: z.enum(['active', 'disabled', 'expired', 'quota_exhausted']).optional(),
    unit: z.literal('USD').optional(),
    balance: money.nullish(),
    remaining: money.nullish(),
    expires_at: time,
    quota: quota.nullish(),
    rate_limits: z
      .array(
        quota.extend({
          window: z.enum(['5h', '1d', '7d']),
          reset_at: time
        })
      )
      .max(3)
      .nullish(),
    subscription: z
      .object({
        daily_limit_usd: money.nullish(),
        daily_usage_usd: amount,
        weekly_limit_usd: money.nullish(),
        weekly_usage_usd: amount,
        monthly_limit_usd: money.nullish(),
        monthly_usage_usd: amount,
        expires_at: time
      })
      .nullish()
  })
})

function timestamp(value: string | null | undefined): number | null {
  if (!value) {
    return null
  }
  const ms = Date.parse(value)
  return Number.isFinite(ms) && ms >= 0 ? ms : null
}

function makeLimit(
  period: Sub2ApiPeriod,
  total: number | null | undefined,
  spent: number | null | undefined,
  left?: number | null,
  reset?: string | null
): Sub2ApiLimit {
  const subscription = period === 'daily' || period === 'weekly' || period === 'monthly'
  const unlimited = subscription && total !== undefined && (total === null || total <= 0)
  const limit = total !== undefined && total !== null && total > 0 ? total : null
  const used = spent ?? (limit !== null && left != null ? Math.max(0, limit - left) : null)
  const remaining = left ?? (limit !== null && used !== null ? Math.max(0, limit - used) : null)
  return {
    period,
    limit,
    used,
    remaining,
    unlimited,
    resetsAt: timestamp(reset),
    usedPercent: limit !== null && used !== null ? Math.min(100, (used / limit) * 100) : null
  }
}

export type Sub2ApiParsed = { usage: Sub2ApiUsage } | { failure: 'parse' | 'authentication' }

// GatewayHandler.Usage sends only the key limits OR the underlying wallet/subscription.
export function parseSub2ApiUsage(payload: unknown, now = Date.now()): Sub2ApiParsed {
  if (payload && typeof payload === 'object' && 'isValid' in payload && payload.isValid === false) {
    return { failure: 'authentication' }
  }
  const parsed = Payload.safeParse(payload)
  if (!parsed.success) {
    return { failure: 'parse' }
  }
  const data = parsed.data
  if (data.status === 'disabled') {
    return { failure: 'authentication' }
  }
  const limits: Sub2ApiLimit[] = []
  let kind: Sub2ApiUsage['kind']
  let remaining: number | null = null
  let expiresAt = timestamp(data.expires_at)
  let unlimited = false
  if (data.mode === 'quota_limited') {
    kind = 'key'
    if (data.remaining != null && data.remaining < 0) {
      return { failure: 'parse' }
    }
    if (data.quota) {
      const quota = makeLimit(
        'quota',
        data.quota.limit,
        data.quota.used,
        data.quota.remaining ?? data.remaining
      )
      limits.push(quota)
      remaining = quota.remaining
    }
    for (const window of data.rate_limits ?? []) {
      if (limits.some((row) => row.period === window.window)) {
        return { failure: 'parse' }
      }
      limits.push(
        makeLimit(window.window, window.limit, window.used, window.remaining, window.reset_at)
      )
    }
  } else if (data.balance != null) {
    kind = 'wallet'
    remaining = data.balance
  } else {
    kind = 'subscription'
    const subscription = data.subscription
    if (subscription) {
      if (data.remaining != null && data.remaining < 0 && data.remaining !== -1) {
        return { failure: 'parse' }
      }
      expiresAt = timestamp(subscription.expires_at)
      for (const period of ['daily', 'weekly', 'monthly'] as const) {
        limits.push(
          makeLimit(
            period,
            subscription[`${period}_limit_usd`],
            subscription[`${period}_usage_usd`]
          )
        )
      }
      // Only subscriptions use -1 as an unlimited sentinel. A wallet may be overdrawn.
      unlimited =
        data.remaining === -1 || (data.remaining == null && limits.every((row) => row.unlimited))
      remaining = unlimited ? null : (data.remaining ?? null)
      if (
        !unlimited &&
        remaining === null &&
        limits.every((row) => row.unlimited || row.remaining !== null)
      ) {
        remaining = Math.min(...limits.map((row) => row.remaining ?? Infinity))
      }
    }
  }
  const expired = data.status === 'expired' || (expiresAt !== null && expiresAt <= now)
  const exhausted =
    data.status === 'quota_exhausted' ||
    (remaining !== null && remaining <= 0) ||
    limits.some((row) => !row.unlimited && (row.remaining === 0 || row.usedPercent === 100))
  const missing =
    remaining === null &&
    !unlimited &&
    !limits.some((row) => row.usedPercent !== null || row.unlimited)
  const status = expired ? 'expired' : exhausted ? 'exhausted' : missing ? 'missing' : 'active'
  return { usage: { kind, remaining, unlimited, expiresAt, status, limits } }
}
