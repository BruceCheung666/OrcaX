import * as z from 'zod'
import { SUB2API_FAILURES } from '../../../src/shared/agent-usage/rate-limits/sub2api-usage'

export const TimestampSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
export const AccountIdSchema = z.string().min(1)

export const RateLimitWindowSchema = z
  .object({
    usedPercent: z.number().finite().min(0).max(100),
    // A window of unknown length arrives as 0; tolerate non-integer durations from newer/older hosts.
    windowMinutes: z
      .number()
      .finite()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .transform((value) => Math.round(value)),
    resetsAt: TimestampSchema.nullish().transform((value) => value ?? null),
    resetDescription: z
      .string()
      .nullish()
      .transform((value) => value ?? null)
  })
  .passthrough()

const RateLimitBucketSchema = RateLimitWindowSchema.extend({
  name: z.string().min(1)
}).passthrough()

const RateLimitResetCreditSchema = z
  .object({
    status: z.string().min(1),
    expiresAt: TimestampSchema.nullable(),
    grantedAt: TimestampSchema.nullable()
  })
  .passthrough()

const RateLimitResetCreditsSchema = z
  .object({
    availableCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    totalEarnedCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    nextExpiresAt: TimestampSchema.nullable().optional(),
    credits: z.array(RateLimitResetCreditSchema).optional()
  })
  .passthrough()

// Names whose login a reading (or failed attempt) used; null id is System default. Malformed stamps name no one.
const UsageReadingAccountSchema = z.object({
  accountId: AccountIdSchema.nullable(),
  runtime: z.enum(['host', 'wsl']),
  wslDistro: z.string().min(1).nullable()
})

const ManagedUsageReadingAccountSchema = UsageReadingAccountSchema.extend({
  accountId: AccountIdSchema
})

const AntigravityUsageAccountSchema = z.object({
  id: AccountIdSchema.nullable(),
  email: z.string().nullable()
})

const UsageMetadataSchema = z
  .object({
    readingAccount: UsageReadingAccountSchema.optional().catch(undefined),
    attemptedAccount: UsageReadingAccountSchema.optional().catch(undefined),
    authFailureAccount: ManagedUsageReadingAccountSchema.optional().catch(undefined),
    // Malformed stamps stay present as unattributed so callers never treat them as legacy unstamped readings.
    account: AntigravityUsageAccountSchema.optional().catch({ id: null, email: null }),
    unverifiableOwner: z.boolean().optional().catch(true),
    unsupportedUsage: z.boolean().optional().catch(undefined)
  })
  .passthrough()

const PrepaidBalanceEntrySchema = z
  .object({
    currencyCode: z.string().min(1),
    total: z.number().finite(),
    granted: z.number().finite(),
    toppedUp: z.number().finite()
  })
  .passthrough()

const PrepaidAccountBalanceSchema = z
  .object({
    available: z.boolean(),
    entries: z.array(PrepaidBalanceEntrySchema)
  })
  .passthrough()

const Sub2ApiTimestamp = TimestampSchema.max(8_640_000_000_000_000)
const Sub2ApiLimitSchema = z.object({
  period: z.enum(['quota', 'daily', 'weekly', 'monthly', '5h', '1d', '7d']),
  limit: z.number().positive().nullable(),
  used: z.number().nonnegative().nullable(),
  remaining: z.number().nonnegative().nullable(),
  unlimited: z.boolean(),
  usedPercent: z.number().min(0).max(100).nullable(),
  resetsAt: Sub2ApiTimestamp.nullable()
})
const Sub2ApiReadingSchema = z.object({
  id: AccountIdSchema,
  name: z.string().min(1).max(80),
  usage: z
    .object({
      kind: z.enum(['wallet', 'subscription', 'key']),
      status: z.enum(['active', 'expired', 'exhausted', 'missing']),
      remaining: z.number().nullable(),
      unlimited: z.boolean(),
      expiresAt: Sub2ApiTimestamp.nullable(),
      limits: z.array(Sub2ApiLimitSchema).max(4)
    })
    .nullable(),
  updatedAt: Sub2ApiTimestamp,
  fetching: z.boolean(),
  failure: z.enum(SUB2API_FAILURES).nullable(),
  retryAtMs: Sub2ApiTimestamp.optional()
})

export const ProviderRateLimitsSchema = z
  .object({
    // Any provider the host polls, so a provider added on desktop decodes here too.
    provider: z.string().min(1),
    session: RateLimitWindowSchema.nullish().transform((value) => value ?? null),
    weekly: RateLimitWindowSchema.nullish().transform((value) => value ?? null),
    fableWeekly: RateLimitWindowSchema.nullish().catch(undefined),
    monthly: RateLimitWindowSchema.nullish().catch(undefined),
    sub2apiAccounts: z.array(Sub2ApiReadingSchema).optional().catch(undefined),
    prepaidBalance: PrepaidAccountBalanceSchema.nullish().catch(undefined),
    buckets: z
      .array(z.unknown())
      .nullable()
      .transform((items) => {
        if (!items) {
          return undefined
        }
        const parsed: z.infer<typeof RateLimitBucketSchema>[] = []
        for (const item of items) {
          const bucket = RateLimitBucketSchema.safeParse(item)
          if (bucket.success) {
            parsed.push(bucket.data)
          }
        }
        return parsed
      })
      .optional()
      .catch(undefined),
    rateLimitResetCredits: RateLimitResetCreditsSchema.nullable().optional(),
    updatedAt: TimestampSchema,
    error: z
      .string()
      .nullish()
      .transform((value) => value ?? null),
    status: z.enum(['idle', 'fetching', 'ok', 'error', 'unavailable']),
    usageMetadata: UsageMetadataSchema.optional().catch(undefined)
  })
  .passthrough()

// The slots that carry accounts; their exact identity is checked against the slot below.
export const AccountProviderRateLimitsSchema = ProviderRateLimitsSchema.extend({
  provider: z.enum(['claude', 'codex'])
})
