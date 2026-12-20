import { defineFixture } from '../../../component-fixtures/component-fixture'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  Sub2ApiReading,
  Sub2ApiUsage
} from '../../../../../shared/agent-usage/rate-limits/sub2api-usage'
import { Sub2ApiAccountsSection } from '../../settings/accounts/usage/Sub2ApiAccountsSection'
import { ProviderSegment } from './StatusBarProviderSegment'
import { ProviderPanel } from './provider-usage-panel'
import { UsageRosterPanel } from './UsageRosterPanel'

const now = Date.now()
const hour = 3_600_000
const noop = (): void => {}
const key: Sub2ApiUsage = {
  kind: 'key',
  status: 'active',
  remaining: 78,
  unlimited: false,
  expiresAt: now + 720 * hour,
  limits: [
    {
      period: 'quota',
      limit: 100,
      used: 22,
      remaining: 78,
      usedPercent: 22,
      unlimited: false,
      resetsAt: null
    },
    {
      period: '5h',
      limit: 10,
      used: 8.5,
      remaining: 1.5,
      usedPercent: 85,
      unlimited: false,
      resetsAt: now + hour * 2
    },
    {
      period: '1d',
      limit: 25,
      used: 12,
      remaining: 13,
      usedPercent: 48,
      unlimited: false,
      resetsAt: now + hour * 8
    },
    {
      period: '7d',
      limit: 50,
      used: 20,
      remaining: 30,
      usedPercent: 40,
      unlimited: false,
      resetsAt: now + hour * 70
    }
  ]
}
const wallet: Sub2ApiUsage = {
  kind: 'wallet',
  status: 'active',
  remaining: 26.84,
  unlimited: false,
  expiresAt: null,
  limits: []
}
const subscription: Sub2ApiUsage = {
  kind: 'subscription',
  status: 'exhausted',
  remaining: 0,
  unlimited: false,
  expiresAt: now + hour * 240,
  limits: [
    {
      period: 'daily',
      limit: 10,
      used: 10,
      remaining: 0,
      usedPercent: 100,
      unlimited: false,
      resetsAt: null
    },
    {
      period: 'weekly',
      limit: 50,
      used: 19,
      remaining: 31,
      usedPercent: 38,
      unlimited: false,
      resetsAt: null
    },
    {
      period: 'monthly',
      limit: null,
      used: 87,
      remaining: null,
      usedPercent: null,
      unlimited: true,
      resetsAt: null
    }
  ]
}
function reading(name: string, usage: Sub2ApiUsage | null): Sub2ApiReading {
  return { id: name, name, usage, fetching: false, updatedAt: now - 45_000, failure: null }
}
const accounts = [
  reading('Research', key),
  reading('Personal', wallet),
  reading('Design team', subscription)
]
function provider(readings: Sub2ApiReading[]): ProviderRateLimits {
  return {
    provider: 'sub2api',
    session: null,
    weekly: null,
    status: 'ok',
    error: null,
    updatedAt: now - 45_000,
    sub2apiAccounts: readings
  }
}
const limits = provider(accounts)

function setup(): void {
  let saved = accounts.map(({ id, name }, index) => ({
    id,
    name,
    baseUrl: index === 1 ? 'https://personal.example.com' : 'https://research.example.org/api'
  }))
  window.api.sub2apiAccounts = {
    list: async () => ({ ok: true, value: saved }),
    test: async () => ({ ok: true, value: key }),
    save: async ({ name, id, baseUrl }) => {
      saved = [...saved.filter((item) => item.id !== id), { id: id ?? name, name, baseUrl }]
      return { ok: true, value: saved }
    },
    remove: async (id) => {
      saved = saved.filter((item) => item.id !== id)
      return { ok: true, value: saved }
    }
  }
}

export const accountsSection = defineFixture({
  width: 640,
  setup,
  render: () => (
    <div className="p-6">
      <Sub2ApiAccountsSection limits={limits} readOnly={false} />
    </div>
  )
})
export const editAccount = defineFixture({
  width: 460,
  setup,
  interact: async (frame) => {
    frame.querySelector<HTMLButtonElement>('button[aria-label="Edit account"]')?.click()
    await new Promise(requestAnimationFrame)
    Array.from(frame.querySelectorAll('button'))
      .find((button) => button.textContent === 'Test connection')
      ?.click()
  },
  render: () => (
    <div className="p-6">
      <Sub2ApiAccountsSection limits={limits} readOnly={false} />
    </div>
  )
})
export const readOnly = defineFixture({
  width: 350,
  render: () => (
    <div className="p-4">
      <Sub2ApiAccountsSection
        readOnly
        limits={provider([
          { ...reading('Shared', wallet), failure: 'rate-limited', retryAtMs: now + hour },
          { ...reading('Sandbox', null), failure: 'authentication' },
          reading('Subscription', {
            kind: 'subscription',
            remaining: null,
            unlimited: false,
            expiresAt: null,
            status: 'missing',
            limits: []
          })
        ])}
      />
    </div>
  )
})
export const statusAndDetails = defineFixture({
  width: 380,
  render: () => (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-4 whitespace-nowrap rounded border border-border bg-card px-3 py-1.5 text-xs">
        <ProviderSegment p={limits} display="used" mode="verbose" />
        <ProviderSegment p={provider([accounts[0]])} display="used" mode="compact" />
      </div>
      <div className="rounded-lg border border-border bg-popover p-3.5 shadow-sm">
        <ProviderPanel p={limits} />
      </div>
    </div>
  )
})
export const usageRoster = defineFixture({
  width: 460,
  render: () => (
    <div className="p-4">
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger asChild>
          <span className="sr-only">Usage</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-[420px]" variant="picker">
          <UsageRosterPanel
            providers={[limits]}
            display="used"
            statusBarUsageMode="verbose"
            isRefreshing={false}
            onRefresh={noop}
            onOpenProvider={noop}
            onSignIn={noop}
            canSignIn={() => false}
            onManageAccounts={noop}
            onUsageDetails={noop}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
})
