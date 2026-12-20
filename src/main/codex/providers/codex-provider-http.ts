import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import {
  codexProviderBaseUrl,
  isCodexProviderLoopback
} from '../../../shared/agent-accounts/codex/codex-providers'
import { cancelUnreadResponseBody } from '../../lib/unread-response-body'

export type ProviderFetch = (
  input: URL,
  init: RequestInit,
  env: NodeJS.ProcessEnv
) => Promise<Response>

export async function requestProvider(
  send: ProviderFetch,
  baseUrl: string,
  key: string,
  endpoint: 'models' | 'responses' | 'responses/compact',
  signal: AbortSignal,
  body?: string
): Promise<Response> {
  const url = new URL(`${codexProviderBaseUrl(baseUrl)}/${endpoint}`)
  const local = isCodexProviderLoopback(url.hostname)
  if (url.protocol === 'http:' && url.hostname === 'localhost') {
    url.hostname = '127.0.0.1'
  }
  let response: Response
  try {
    response = await send(
      url,
      {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          accept: body === undefined ? 'application/json' : 'text/event-stream, application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' })
        },
        body,
        signal,
        credentials: 'omit',
        redirect: 'manual'
      },
      local ? {} : process.env
    )
  } catch {
    throw new CodexProviderError('unreachable')
  }
  if (response.redirected || (response.status >= 300 && response.status < 400)) {
    await cancelUnreadResponseBody(response)
    throw new CodexProviderError('redirected')
  }
  return response
}
