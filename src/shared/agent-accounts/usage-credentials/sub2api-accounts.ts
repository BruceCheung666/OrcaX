import type { Sub2ApiFailure, Sub2ApiUsage } from '../../agent-usage/rate-limits/sub2api-usage'

export type Sub2ApiAccount = { id: string; name: string; baseUrl: string }
export type Sub2ApiDraft = Omit<Sub2ApiAccount, 'id'> & { id?: string; apiKey: string }
export type Sub2ApiAccountError =
  | Sub2ApiFailure
  | 'invalid-url'
  | 'invalid-name'
  | 'invalid-key'
  | 'new-key'
  | 'not-found'
  | 'duplicate'
export type Sub2ApiResult<T> = { ok: true; value: T } | { ok: false; error: Sub2ApiAccountError }

export type Sub2ApiAccountsApi = {
  list(): Promise<Sub2ApiResult<Sub2ApiAccount[]>>
  test(draft: Sub2ApiDraft): Promise<Sub2ApiResult<Sub2ApiUsage>>
  save(draft: Sub2ApiDraft): Promise<Sub2ApiResult<Sub2ApiAccount[]>>
  remove(id: string): Promise<Sub2ApiResult<Sub2ApiAccount[]>>
}

/** Normalize pasteable site, API base and usage URLs to one credential scope, including any mount path. */
export function normalizeSub2ApiBase(raw: string): string | null {
  const input = raw.trim()
  if (
    input.length > 2048 ||
    !/^https?:\/\/[^/]/i.test(input) ||
    /[\s\p{Cc}\p{Bidi_Control}\\?#@]/u.test(input)
  ) {
    return null
  }
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return null
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !local) || url.username || url.password) {
    return null
  }
  const path = url.pathname.replace(/\/+$/, '').replace(/\/v1(?:\/usage)?$/, '')
  if (/\/{2}|%(?:2f|5c|00|0a|0d)|\/v1(?:\/usage)?$|\/$/i.test(path)) {
    return null
  }
  const base = url.origin + path
  return base.length <= 2048 ? base : null
}
