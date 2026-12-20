import { timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { assertJsonTextStructureWithinLimits } from '../../../shared/json-stream/json-text-structure-limit'
import { API_RESPONSE_JSON_LIMITS } from '../../../shared/network/fetch-response-body'
import { cancelUnreadResponseBody } from '../../lib/unread-response-body'
import { requestProvider, type ProviderFetch } from './codex-provider-http'

export const CODEX_PROVIDER_KEY_ENV = 'ORCAX_CODEX_PROVIDER_API_KEY'

export type ProviderAccess = {
  token: string
  baseUrl: string
  key: string
  models: Set<string>
  revoked: AbortController
}

type RelayOptions = {
  lookup(id: string): ProviderAccess | undefined
  send: ProviderFetch
  isCurrent?(): Promise<boolean>
  takeTicket?(authorization: string): Buffer | undefined
}

export type ProviderRelay = {
  port: number
  close(): void
}

function authorized(header: string | undefined, grant: ProviderAccess): boolean {
  const supplied = Buffer.from(header ?? '')
  const expected = Buffer.from(`Bearer ${grant.token}`)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

function refuse(res: ServerResponse, status: number): void {
  if (res.headersSent) {
    res.destroy()
    return
  }
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(
    JSON.stringify({
      error: { message: new CodexProviderError('relayFailed').message, code: status }
    })
  )
}

async function readBody(req: IncomingMessage, models: Set<string>): Promise<string | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 64 * 1024 * 1024) {
      return null
    }
    chunks.push(chunk)
  }
  const body = Buffer.concat(chunks, size).toString('utf8')
  try {
    assertJsonTextStructureWithinLimits(body, API_RESPONSE_JSON_LIMITS)
    const data: unknown = JSON.parse(body)
    // Use the checked model even if the incoming JSON repeated a field.
    return isRecord(data) && typeof data.model === 'string' && models.has(data.model)
      ? JSON.stringify(data)
      : null
  } catch {
    return null
  }
}

// Check across chunk boundaries too. A provider can echo a bearer in a successful SSE error.
async function* responseBytes(body: ReadableStream<Uint8Array>, key: string) {
  const reader = body.getReader()
  let pending = Buffer.alloc(0)
  const secret = Buffer.from(key.length < 4 ? `Bearer ${key}` : key)
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        yield pending
        return
      }
      const bytes = Buffer.allocUnsafe(pending.length + value.byteLength)
      pending.copy(bytes)
      Buffer.from(value).copy(bytes, pending.length)
      if (bytes.includes(secret)) {
        throw new CodexProviderError('unsafeResponse')
      }
      const end = Math.max(bytes.lastIndexOf(10) + 1, bytes.length - secret.length + 1)
      yield bytes.subarray(0, end)
      pending = bytes.subarray(end)
    }
  } finally {
    reader.releaseLock()
  }
}

async function forward(
  req: IncomingMessage,
  res: ServerResponse,
  options: RelayOptions
): Promise<void> {
  if (
    req.method !== 'POST' ||
    req.headers.origin ||
    req.headers['content-encoding'] ||
    req.headers.host !== `127.0.0.1:${req.socket.localPort}`
  ) {
    refuse(res, 403)
    return
  }
  if (req.url === '/daemon' && options.takeTicket) {
    const sealed = options.takeTicket(req.headers.authorization ?? '')
    if (!sealed) {
      refuse(res, 403)
      return
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(sealed)
    return
  }
  const match = /^\/([a-z0-9_-]+)\/v1\/(responses(?:\/compact)?)$/.exec(req.url ?? '')
  const grant = match && options.lookup(match[1])
  if (!match || !grant || !authorized(req.headers.authorization, grant)) {
    refuse(res, 403)
    return
  }
  const controller = new AbortController()
  res.once('close', () => controller.abort())
  const signal = AbortSignal.any([controller.signal, grant.revoked.signal])
  const body = await readBody(req, grant.models)
  if (body === null) {
    refuse(res, 400)
    return
  }
  if (signal.aborted || (options.isCurrent && !(await options.isCurrent()))) {
    refuse(res, 403)
    return
  }
  const endpoint = match[2] === 'responses/compact' ? 'responses/compact' : 'responses'
  const upstream = await requestProvider(
    options.send,
    grant.baseUrl,
    grant.key,
    endpoint,
    signal,
    body
  )
  try {
    if (!upstream.ok || !upstream.body) {
      refuse(res, upstream.status >= 400 ? upstream.status : 502)
      return
    }
    const streaming = upstream.headers.get('content-type')?.startsWith('text/event-stream')
    res.writeHead(200, {
      'content-type': streaming ? 'text/event-stream' : 'application/json',
      'cache-control': 'no-store'
    })
    await pipeline(responseBytes(upstream.body, grant.key), res, { signal })
  } finally {
    await cancelUnreadResponseBody(upstream)
  }
}

export function listenProviderRelay(options: RelayOptions): Promise<ProviderRelay> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      void forward(req, res, options).catch(() => refuse(res, 502))
    })
    server.on('error', () => reject(new CodexProviderError('relayUnavailable')))
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close()
        reject(new CodexProviderError('relayUnavailable'))
        return
      }
      server.unref()
      resolve({
        port: address.port,
        close() {
          server.close()
          server.closeAllConnections?.()
        }
      })
    })
  })
}

export function relayUrl(id: string, port: number): string {
  return `http://127.0.0.1:${port}/${id}/v1`
}
