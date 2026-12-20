import { createServer, type RequestListener } from 'node:http'
import { once } from 'node:events'
import { afterEach, expect, it } from 'vitest'
import { Sub2ApiUsageCache } from '../../service/sub2api-usage-cache'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { fetchSub2ApiUsage } from './sub2api-fetcher'

const servers = new Set<ReturnType<typeof createServer>>()
const apiKey = 'sk-only-a-placeholder'

async function listen(handler: RequestListener): Promise<string> {
  const server = createServer(handler)
  servers.add(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Expected loopback port')
  }
  return `http://127.0.0.1:${address.port}`
}

afterEach(async () => {
  for (const server of servers) {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  servers.clear()
})

it('uses Bearer GET on the scoped usage endpoint and never follows a redirect or relays untrusted errors', async () => {
  let redirected = false
  const baseUrl = await listen((req, res) => {
    if (req.url === '/elsewhere') {
      redirected = true
    }
    if (req.method !== 'GET' || req.headers.authorization !== `Bearer ${apiKey}`) {
      res.writeHead(401).end(apiKey)
    } else if (req.url === '/mount/v1/usage') {
      res.writeHead(302, { location: '/elsewhere' }).end(apiKey)
    } else {
      res.writeHead(403).end(apiKey)
    }
  })
  expect(await fetchSub2ApiUsage({ baseUrl: `${baseUrl}/mount`, apiKey })).toEqual({
    failure: 'redirect'
  })
  expect(redirected).toBe(false)
  expect(await fetchSub2ApiUsage({ baseUrl, apiKey: 'invalid' })).toEqual({
    failure: 'authentication'
  })
  expect(await fetchSub2ApiUsage({ baseUrl, apiKey })).toEqual({ failure: 'forbidden' })
})

it('keeps independent accounts through throttling and discards a deleted account’s in-flight reading', async () => {
  const pending = Promise.withResolvers<void>()
  let requests = 0
  const site = await listen((req, res) => {
    if (req.url === '/hold/v1/usage') {
      pending.resolve()
      return
    }
    if (req.url === '/busy/v1/usage' && ++requests === 1) {
      res.writeHead(429, { 'Retry-After': '3600' }).end(apiKey)
      return
    }
    res.end(
      JSON.stringify({ mode: 'unrestricted', isValid: true, balance: 12.5, planName: apiKey })
    )
  })
  const accounts = ['busy', 'wallet', 'hold'].map((id) => ({
    id,
    name: id,
    baseUrl: `${site}/${id}`,
    apiKey,
    revision: id
  }))
  const states: ProviderRateLimits[] = []
  const cache = new Sub2ApiUsageCache(
    (state) => states.push(state),
    async () => accounts.slice()
  )
  const signal = new AbortController().signal
  const refresh = cache.refresh(signal)
  await pending.promise
  accounts.pop()
  cache.invalidate('hold')
  await refresh
  await cache.refresh(signal)
  expect(states.at(-1)?.sub2apiAccounts).toMatchObject([
    { id: 'busy', failure: 'rate-limited', usage: null },
    { id: 'wallet', failure: null, usage: { kind: 'wallet', remaining: 12.5 } }
  ])
  await cache.refresh(signal, true, 'busy')
  expect(states.at(-1)?.sub2apiAccounts?.[0]).toMatchObject({
    failure: null,
    usage: { remaining: 12.5 }
  })
  expect(JSON.stringify(states)).not.toContain(apiKey)
  expect(JSON.stringify(states)).not.toContain(site)
})

it('retains only successful readings across transient failures and drops them on authentication failure', async () => {
  let status = 200
  const baseUrl = await listen((_req, res) => {
    res
      .writeHead(status)
      .end(
        status === 200
          ? JSON.stringify({ mode: 'unrestricted', isValid: true, balance: 5 })
          : apiKey
      )
  })
  const account = { id: 'one', revision: 'r1', name: 'Test', baseUrl, apiKey }
  const history: ProviderRateLimits[] = []
  const cache = new Sub2ApiUsageCache(
    (state) => history.push(state),
    async () => [account]
  )
  const signal = new AbortController().signal
  await cache.refresh(signal)
  const updatedAt = history.at(-1)?.updatedAt
  status = 503
  await cache.refresh(signal, true)
  expect(history.at(-1)).toMatchObject({
    status: 'error',
    updatedAt,
    sub2apiAccounts: [{ failure: 'server', updatedAt, usage: { remaining: 5 } }]
  })
  status = 401
  await cache.refresh(signal, true)
  expect(history.at(-1)).toMatchObject({
    status: 'error',
    updatedAt: 0,
    sub2apiAccounts: [{ failure: 'authentication', updatedAt: 0, usage: null }]
  })
})

it('re-reads a roster invalidated while opening storage and cannot publish an obsolete credential', async () => {
  const opened = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const baseUrl = await listen((req, res) => {
    res.end(
      JSON.stringify({
        mode: 'unrestricted',
        isValid: true,
        balance: req.headers.authorization === 'Bearer replacement' ? 17 : 42
      })
    )
  })
  const original = { id: 'same', revision: 'before', name: 'Old', apiKey, baseUrl }
  let current = original
  const history: ProviderRateLimits[] = []
  const cache = new Sub2ApiUsageCache(
    (state) => history.push(state),
    async () => {
      const captured = current
      opened.resolve()
      await resume.promise
      return [captured]
    }
  )
  const started = cache.refresh(new AbortController().signal, true, original.id)
  await opened.promise
  current = { ...original, revision: 'after', name: 'New', apiKey: 'replacement' }
  cache.invalidate(original.id)
  resume.resolve()
  await started
  expect(history.at(-1)?.sub2apiAccounts).toMatchObject([{ name: 'New', usage: { remaining: 17 } }])
  expect(JSON.stringify(history)).not.toContain('Old')
})

it('shares a refresh that finished while another forced refresh was opening the keychain', async () => {
  const sending = Promise.withResolvers<void>()
  const reply = Promise.withResolvers<void>()
  const opening = Promise.withResolvers<void>()
  const unlock = Promise.withResolvers<void>()
  let balance = 19
  const baseUrl = await listen(async (_req, res) => {
    sending.resolve()
    await reply.promise
    res.end(JSON.stringify({ mode: 'unrestricted', isValid: true, balance }))
  })
  const accounts = [{ id: 'one', revision: 'r1', name: 'Test', baseUrl, apiKey }]
  let hold = false
  const states: ProviderRateLimits[] = []
  const cache = new Sub2ApiUsageCache(
    (state) => states.push(state),
    async () => {
      if (hold) {
        opening.resolve()
        await unlock.promise
      }
      return accounts
    }
  )
  const signal = new AbortController().signal
  const first = cache.refresh(signal, true, 'one')
  await sending.promise
  hold = true
  const concurrent = cache.refresh(signal, true)
  await opening.promise
  reply.resolve()
  await first
  balance = 10
  unlock.resolve()
  await concurrent
  expect(states.at(-1)?.sub2apiAccounts?.[0].usage?.remaining).toBe(19)
  await cache.refresh(signal, true, 'one')
  expect(states.at(-1)?.sub2apiAccounts?.[0].usage?.remaining).toBe(10)
})
