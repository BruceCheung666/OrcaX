import { normalizeSub2ApiBase } from '../../../../shared/agent-accounts/usage-credentials/sub2api-accounts'
import type {
  Sub2ApiFailure,
  Sub2ApiUsage
} from '../../../../shared/agent-usage/rate-limits/sub2api-usage'
import { readFetchResponseJsonWithinLimit } from '../../../../shared/network/fetch-response-body'
import { fetchOverNodeHttp } from '../../../bots/tool-relay/bot-tool-relay-loopback-fetch'
import { getMainHttpClient } from '../../../network/http-client'
import { parseUsageRetryAfterMs } from '../usage-retry-after'
import { parseSub2ApiUsage } from './sub2api-usage-parser'

type FetchResult = { usage: Sub2ApiUsage } | { failure: Sub2ApiFailure; retryAtMs?: number }

export async function fetchSub2ApiUsage(
  account: { baseUrl: string; apiKey: string },
  signal?: AbortSignal
): Promise<FetchResult> {
  const base = normalizeSub2ApiBase(account.baseUrl)
  if (!base || base !== account.baseUrl) {
    return { failure: 'endpoint' }
  }
  const timeout = AbortSignal.timeout(15_000)
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  let response: Response
  try {
    const init: RequestInit = {
      method: 'GET',
      headers: { Authorization: `Bearer ${account.apiKey}`, Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'manual',
      cache: 'no-store',
      signal: requestSignal
    }
    const url = new URL(`${base}/v1/usage`)
    if (url.protocol === 'http:') {
      // A development key must never cross an environment or system HTTP proxy.
      if (url.hostname === 'localhost') {
        url.hostname = '127.0.0.1'
      }
      response = await fetchOverNodeHttp(url.href, init)
    } else {
      response = await getMainHttpClient().fetch(url.href, init)
    }
  } catch {
    return { failure: timeout.aborted ? 'timeout' : 'network' }
  }
  if (!response.ok || response.redirected) {
    await response.body?.cancel().catch(() => undefined)
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      return { failure: 'redirect' }
    }
    if (response.status === 401) {
      return { failure: 'authentication' }
    }
    if (response.status === 403) {
      return { failure: 'forbidden' }
    }
    if (response.status === 408) {
      return { failure: 'timeout' }
    }
    if (response.status === 429) {
      const delay = parseUsageRetryAfterMs(response.headers.get('retry-after')) ?? 60_000
      return { failure: 'rate-limited', retryAtMs: Date.now() + delay }
    }
    return { failure: response.status >= 500 ? 'server' : 'endpoint' }
  }
  try {
    const json = await readFetchResponseJsonWithinLimit<unknown>(response, 1024 * 1024)
    return parseSub2ApiUsage(json)
  } catch {
    return { failure: timeout.aborted ? 'timeout' : 'parse' }
  }
}
