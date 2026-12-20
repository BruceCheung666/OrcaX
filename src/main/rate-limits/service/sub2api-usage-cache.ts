import type {
  ProviderRateLimits,
  UsageRateLimitFailureKind
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  Sub2ApiFailure,
  Sub2ApiReading
} from '../../../shared/agent-usage/rate-limits/sub2api-usage'
import { PrioritySemaphore } from '../../../shared/concurrency/priority-semaphore'
import type { Sub2ApiCredential } from '../../sub2api/sub2api-account-store'
import { MIN_REFETCH_MS, STALE_THRESHOLD_MS } from './service-types'

const FAILURE_KINDS: Record<Sub2ApiFailure, UsageRateLimitFailureKind> = {
  authentication: 'stale-token',
  forbidden: 'missing-scope',
  network: 'network',
  timeout: 'network',
  'rate-limited': 'rate-limited',
  server: 'server',
  endpoint: 'usage-unavailable',
  redirect: 'usage-unavailable',
  parse: 'parse',
  storage: 'keychain-unavailable'
}

type Slot = {
  revision: string
  reading: Sub2ApiReading
  controller: AbortController
  pending?: { signal: AbortSignal; task: Promise<void> }
  checkedAt: number
  lastCompletion: number
}

function snapshot(accounts: Sub2ApiReading[], storageError = false): ProviderRateLimits {
  const fetching = accounts.some((item) => item.fetching)
  const empty = !accounts.length && !storageError
  const failure = storageError
    ? 'storage'
    : !fetching && accounts.every((item) => item.failure)
      ? accounts[0]?.failure
      : null
  const failureKind = failure ? FAILURE_KINDS[failure] : empty ? 'missing-credentials' : undefined
  const retryAtMs =
    accounts.length && accounts.every((item) => item.retryAtMs)
      ? Math.min(...accounts.map((item) => item.retryAtMs ?? Infinity))
      : undefined
  const updatedAt = accounts.reduce((last, item) => Math.max(last, item.updatedAt), 0)
  return {
    provider: 'sub2api',
    session: null,
    weekly: null,
    sub2apiAccounts: accounts,
    updatedAt,
    status: empty
      ? 'unavailable'
      : fetching
        ? 'fetching'
        : failure
          ? 'error'
          : updatedAt
            ? 'ok'
            : 'idle',
    error: failure ? 'Sub2API usage unavailable' : null,
    usageMetadata: { source: 'web', failureKind, retryAtMs }
  }
}

async function readCredentials() {
  const { sub2ApiStore } = await import('../../sub2api/sub2api-account-store')
  return sub2ApiStore.read()
}

function fresh(reading: Sub2ApiReading, now: number): boolean {
  return (
    reading.updatedAt > 0 &&
    now >= reading.updatedAt &&
    now - reading.updatedAt < STALE_THRESHOLD_MS
  )
}

export class Sub2ApiUsageCache {
  private slots = new Map<string, Slot>()
  private generation = 0
  private completions = 0
  private loading?: Promise<Sub2ApiCredential[]>
  private readonly permits = new PrioritySemaphore(4)

  constructor(
    private readonly publish: (limits: ProviderRateLimits) => void,
    private readonly read: () => Promise<Sub2ApiCredential[]> = readCredentials
  ) {}

  invalidate(id: string): void {
    this.generation++
    this.loading = undefined
    this.slots.get(id)?.controller.abort()
    this.slots.delete(id)
    this.emit()
  }

  private emit(): void {
    this.publish(snapshot(Array.from(this.slots.values(), (slot) => slot.reading)))
  }

  async refresh(
    signal: AbortSignal,
    force = false,
    id?: string,
    pollInterval = MIN_REFETCH_MS
  ): Promise<void> {
    if (signal.aborted) {
      return
    }
    const started = this.completions
    let accounts: Sub2ApiCredential[]
    let generation: number
    do {
      generation = this.generation
      const loading = (this.loading ??= this.read())
      try {
        accounts = await loading
      } catch {
        if (!signal.aborted && generation === this.generation) {
          for (const slot of this.slots.values()) {
            slot.controller.abort()
          }
          this.slots.clear()
          this.publish(snapshot([], true))
        }
        return
      } finally {
        if (this.loading === loading) {
          this.loading = undefined
        }
      }
      if (signal.aborted) {
        return
      }
    } while (generation !== this.generation)
    const current = new Map<string, Slot>()
    for (const account of accounts) {
      const previous = this.slots.get(account.id)
      const slot =
        previous?.revision === account.revision
          ? previous
          : {
              revision: account.revision,
              controller: new AbortController(),
              checkedAt: 0,
              lastCompletion: 0,
              reading: {
                id: account.id,
                name: account.name,
                fetching: false,
                usage: null,
                updatedAt: 0,
                failure: null
              }
            }
      current.set(account.id, slot)
    }
    for (const [key, slot] of this.slots) {
      if (current.get(key) !== slot) {
        slot.controller.abort()
      }
    }
    this.slots = current
    const now = Date.now()
    const tasks: Promise<void>[] = []
    for (const account of accounts) {
      const slot = current.get(account.id)
      if (!slot) {
        continue
      }
      if (slot.reading.failure && slot.reading.usage && !fresh(slot.reading, now)) {
        slot.reading = { ...slot.reading, usage: null, updatedAt: 0 }
      }
      if (id && account.id !== id) {
        continue
      }
      if (slot.pending && !slot.pending.signal.aborted) {
        tasks.push(slot.pending.task)
        continue
      }
      // A sibling request may already have finished while this one waited for the keychain.
      if (slot.lastCompletion > started) {
        continue
      }
      const age = now - slot.checkedAt
      if (
        !force &&
        ((slot.reading.retryAtMs ?? 0) > now ||
          (slot.checkedAt > 0 && age >= 0 && age < Math.min(MIN_REFETCH_MS, pollInterval)))
      ) {
        continue
      }
      const request = AbortSignal.any([signal, slot.controller.signal])
      slot.reading = { ...slot.reading, fetching: true }
      const task = this.fetch(account, slot, request)
      slot.pending = { signal: request, task }
      tasks.push(task)
    }
    this.emit()
    await Promise.all(tasks)
  }

  private async fetch(account: Sub2ApiCredential, slot: Slot, signal: AbortSignal): Promise<void> {
    const result = await this.permits
      .acquire(0, signal)
      .then(async (release) => {
        try {
          const { fetchSub2ApiUsage } = await import('../providers/sub2api/sub2api-fetcher')
          return await fetchSub2ApiUsage(account, signal)
        } finally {
          release()
        }
      })
      .catch(() => ({ failure: 'network' as const }))
    // Deleting or editing an account invalidates even a response already in flight.
    if (slot.controller.signal.aborted || slot.pending?.signal !== signal) {
      return
    }
    slot.pending = undefined
    const previous = slot.reading
    if (signal.aborted) {
      // The policy gate already replaced this provider's published state.
      slot.reading = { ...previous, fetching: false }
      return
    }
    const now = Date.now()
    slot.checkedAt = now
    slot.lastCompletion = ++this.completions
    const failure = 'failure' in result ? result.failure : null
    const keep =
      failure &&
      ['timeout', 'network', 'rate-limited', 'server'].includes(failure) &&
      fresh(previous, now)
    slot.reading = {
      id: account.id,
      name: account.name,
      fetching: false,
      failure,
      usage: 'usage' in result ? result.usage : keep ? previous.usage : null,
      updatedAt: 'usage' in result ? now : keep ? previous.updatedAt : 0,
      retryAtMs: 'retryAtMs' in result ? result.retryAtMs : undefined
    }
    this.emit()
  }
}
