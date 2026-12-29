import { describe, expect, it } from 'vitest'
import { parseSub2ApiUsage } from './sub2api-usage-parser'

const unrestricted = { mode: 'unrestricted', isValid: true, unit: 'USD' }
const key = { mode: 'quota_limited', isValid: true, status: 'active' }

describe('Sub2API /v1/usage', () => {
  it('keeps wallet overdrafts distinct from unlimited and unreported subscription balances', () => {
    expect(parseSub2ApiUsage({ ...unrestricted, balance: -1, remaining: -1 })).toMatchObject({
      usage: { kind: 'wallet', remaining: -1, status: 'exhausted', unlimited: false }
    })
    expect(
      parseSub2ApiUsage({
        ...unrestricted,
        remaining: -1,
        subscription: { daily_limit_usd: null, weekly_limit_usd: 0, monthly_limit_usd: null }
      })
    ).toMatchObject({
      usage: { kind: 'subscription', remaining: null, status: 'active', unlimited: true }
    })
    expect(parseSub2ApiUsage({ ...unrestricted, planName: 'plan without context' })).toMatchObject({
      usage: {
        kind: 'subscription',
        remaining: null,
        status: 'missing',
        unlimited: false,
        limits: []
      }
    })
  })

  it('preserves subscription windows, distinguishes a missing limit from a null one, and respects the expiry offset', () => {
    expect(
      parseSub2ApiUsage(
        {
          ...unrestricted,
          remaining: 0,
          subscription: {
            daily_limit_usd: 10,
            daily_usage_usd: 12,
            weekly_limit_usd: null,
            weekly_usage_usd: 24,
            monthly_usage_usd: 35,
            expires_at: '2026-01-01T08:00:00+08:00'
          }
        },
        1767225600000
      )
    ).toMatchObject({
      usage: {
        kind: 'subscription',
        status: 'expired',
        expiresAt: 1767225600000,
        limits: [
          { period: 'daily', limit: 10, used: 12, remaining: 0, usedPercent: 100 },
          { period: 'weekly', used: 24, limit: null, unlimited: true, usedPercent: null },
          { period: 'monthly', used: 35, limit: null, unlimited: false, usedPercent: null }
        ]
      }
    })
  })

  it('keeps key quota and each rolling window separate without inferring resets from stale starts', () => {
    expect(
      parseSub2ApiUsage({
        ...key,
        quota: { limit: 80, used: 20, remaining: 60, unit: 'USD' },
        rate_limits: [
          { window: '5h', limit: 10, used: 3, remaining: 7, reset_at: '2026-01-01T00:00:00Z' },
          { window: '1d', limit: 30, used: 0, remaining: 30, window_start: '2024-01-01T00:00:00Z' },
          { window: '7d', limit: 60, used: 60, remaining: 0 }
        ]
      })
    ).toMatchObject({
      usage: {
        kind: 'key',
        status: 'exhausted',
        remaining: 60,
        limits: [
          { period: 'quota', usedPercent: 25, remaining: 60 },
          { period: '5h', usedPercent: 30, resetsAt: 1767225600000 },
          { period: '1d', usedPercent: 0, resetsAt: null },
          { period: '7d', usedPercent: 100, remaining: 0 }
        ]
      }
    })
    expect(
      parseSub2ApiUsage({ ...key, rate_limits: [{ window: '5h', limit: 25, used: 2.5 }] })
    ).toMatchObject({
      usage: {
        status: 'active',
        remaining: null,
        limits: [{ period: '5h', usedPercent: 10, remaining: 22.5 }]
      }
    })
    expect(parseSub2ApiUsage({ ...key, quota: { limit: null } })).toMatchObject({
      usage: { status: 'missing', limits: [{ unlimited: false }] }
    })
    expect(parseSub2ApiUsage({ ...key, status: 'quota_exhausted' })).toMatchObject({
      usage: { status: 'exhausted' }
    })
    expect(parseSub2ApiUsage({ ...key, status: 'expired' })).toMatchObject({
      usage: { status: 'expired' }
    })
    expect(parseSub2ApiUsage(key)).toMatchObject({
      usage: { status: 'missing', remaining: null, unlimited: false }
    })
  })

  it('rejects malformed or invalid readings and never forwards server-controlled strings', () => {
    expect(parseSub2ApiUsage({ ...unrestricted, balance: '0' })).toEqual({ failure: 'parse' })
    expect(parseSub2ApiUsage({ isValid: false })).toEqual({ failure: 'authentication' })
    expect(parseSub2ApiUsage({ ...unrestricted, subscription: {}, remaining: -2 })).toEqual({
      failure: 'parse'
    })
    expect(parseSub2ApiUsage({ ...unrestricted, isValid: false })).toEqual({
      failure: 'authentication'
    })
    expect(
      parseSub2ApiUsage({ ...key, rate_limits: [{ window: '5h' }, { window: '5h' }] })
    ).toEqual({ failure: 'parse' })
    const usage = parseSub2ApiUsage({
      ...unrestricted,
      balance: 0,
      planName: 'sk-echo',
      usage: { secret: 'sk-echo' },
      error: 'sk-echo'
    })
    expect(JSON.stringify(usage)).not.toContain('sk-echo')
  })
})
