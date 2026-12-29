export type Sub2ApiPeriod = 'quota' | 'daily' | 'weekly' | 'monthly' | '5h' | '1d' | '7d'

export type Sub2ApiLimit = {
  period: Sub2ApiPeriod
  limit: number | null
  used: number | null
  remaining: number | null
  unlimited: boolean
  usedPercent: number | null
  resetsAt: number | null
}

export type Sub2ApiUsage = {
  kind: 'wallet' | 'subscription' | 'key'
  remaining: number | null
  unlimited: boolean
  expiresAt: number | null
  status: 'active' | 'expired' | 'exhausted' | 'missing'
  limits: Sub2ApiLimit[]
}

export const SUB2API_FAILURES = [
  'authentication',
  'forbidden',
  'network',
  'timeout',
  'rate-limited',
  'server',
  'endpoint',
  'redirect',
  'parse',
  'storage'
] as const
export type Sub2ApiFailure = (typeof SUB2API_FAILURES)[number]

// Only these fields cross the account stream. Service addresses stay on the desktop.
export type Sub2ApiReading = {
  id: string
  name: string
  usage: Sub2ApiUsage | null
  updatedAt: number
  fetching: boolean
  failure: Sub2ApiFailure | null
  retryAtMs?: number
}
