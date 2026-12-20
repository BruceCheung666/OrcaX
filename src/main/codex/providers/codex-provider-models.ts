import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import {
  CODEX_PROVIDER_EFFORTS,
  CODEX_PROVIDER_SERVICE_TIERS,
  MAX_CODEX_PROVIDER_MODELS,
  isCodexProviderModel,
  type CodexProviderEndpoint,
  type CodexProviderModelCapabilities,
  type CodexProviderModels
} from '../../../shared/agent-accounts/codex/codex-providers'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import {
  readFetchResponseJsonWithinLimit,
  readFetchResponseTextWithinLimit
} from '../../../shared/network/fetch-response-body'
import { cancelUnreadResponseBody } from '../../lib/unread-response-body'
import { fetchWithNodeEnvProxy } from '../../network/node-env-proxy-fetch'
import { withProviderKey } from './codex-provider-credentials'
import { requestProvider } from './codex-provider-http'

function readChoices(
  values: unknown,
  allowed: readonly string[],
  fields: string[]
): string[] | undefined {
  if (!Array.isArray(values)) {
    return undefined
  }
  const result = new Set<string>()
  for (const row of values) {
    const choice = isRecord(row)
      ? fields.map((field) => row[field]).find((v) => typeof v === 'string')
      : row
    if (typeof choice === 'string' && allowed.includes(choice)) {
      result.add(choice)
    }
  }
  return [...result]
}

function readCapabilities(
  id: string,
  row: Record<string, unknown>
): CodexProviderModelCapabilities | null {
  const efforts = readChoices(
    row.supportedReasoningEfforts ??
      row.supported_reasoning_efforts ??
      row.supported_reasoning_levels ??
      row.reasoning_efforts ??
      row.efforts,
    CODEX_PROVIDER_EFFORTS,
    ['reasoningEffort', 'reasoning_effort', 'effort', 'value']
  )
  const defaultEffort =
    row.defaultReasoningEffort ??
    row.default_reasoning_effort ??
    row.default_reasoning_level ??
    row.defaultEffort ??
    row.default_effort
  const tiers = row.serviceTiers ?? row.service_tiers
  const speeds = row.additionalSpeedTiers ?? row.additional_speed_tiers
  const fast = row.supportsFastMode ?? row.supports_fast_mode
  const listed = readChoices(
    Array.isArray(tiers) && tiers.length ? tiers : (speeds ?? tiers),
    CODEX_PROVIDER_SERVICE_TIERS,
    ['id', 'value', 'service_tier']
  )
  const result: CodexProviderModelCapabilities = { id }
  if (efforts) {
    result.efforts = efforts
  }
  if (
    typeof defaultEffort === 'string' &&
    (efforts ?? CODEX_PROVIDER_EFFORTS).includes(defaultEffort)
  ) {
    result.defaultEffort = defaultEffort
  }
  if (listed || typeof fast === 'boolean') {
    const supported = listed ?? []
    if (fast === true && !supported.some((tier) => tier === 'fast' || tier === 'priority')) {
      supported.push('fast')
    }
    result.serviceTiers = fast === false ? supported.filter((tier) => tier === 'flex') : supported
  }
  return result.efforts || result.defaultEffort || result.serviceTiers ? result : null
}

function importedModels(payload: unknown, key: string): CodexProviderModels {
  const data = isRecord(payload) ? (payload.data ?? payload.models) : payload
  const models = new Set<string>()
  const modelCapabilities: CodexProviderModelCapabilities[] = []
  if (Array.isArray(data)) {
    for (const row of data) {
      const id = isRecord(row) ? (row.id ?? row.slug ?? row.model) : row
      if (
        !isCodexProviderModel(id) ||
        models.has(id) ||
        id === key ||
        (key.length >= 8 && id.includes(key)) ||
        (isRecord(row) && (row.hidden === true || row.visibility === 'hide'))
      ) {
        continue
      }
      models.add(id)
      const capabilities = isRecord(row)
        ? readCapabilities(id, isRecord(row.capabilities) ? { ...row.capabilities, ...row } : row)
        : null
      if (capabilities) {
        modelCapabilities.push(capabilities)
      }
      if (models.size === MAX_CODEX_PROVIDER_MODELS) {
        break
      }
    }
  }
  if (!models.size) {
    throw new CodexProviderError('noModels')
  }
  return { models: [...models], modelCapabilities }
}

async function requireSuccess(response: Response): Promise<void> {
  if (response.ok) {
    return
  }
  await cancelUnreadResponseBody(response)
  if (response.status === 401 || response.status === 403) {
    throw new CodexProviderError('keyRejected')
  }
  throw new CodexProviderError('requestRejected')
}

export async function fetchCodexProviderModels(
  provider: CodexProviderEndpoint,
  apiKey?: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<CodexProviderModels> {
  const { baseUrl, key } = await withProviderKey(provider, env, { apiKey }, (baseUrl, key) => ({
    baseUrl,
    key
  }))
  const response = await requestProvider(
    fetchWithNodeEnvProxy,
    baseUrl,
    key,
    'models',
    AbortSignal.timeout(15_000)
  )
  await requireSuccess(response)
  let payload: unknown
  try {
    payload = await readFetchResponseJsonWithinLimit<unknown>(response, 4 * 1024 * 1024)
  } catch {
    throw new CodexProviderError('invalidCatalog')
  }
  return importedModels(payload, key)
}

function successfulResponse(text: string): boolean {
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed) || parsed.error || parsed.status === 'failed') {
    return false
  }
  if (parsed.type === 'response.completed' || parsed.type === 'response.incomplete') {
    return (
      isRecord(parsed.response) && !parsed.response.error && parsed.response.status !== 'failed'
    )
  }
  return (
    parsed.object === 'response' &&
    (parsed.status === 'completed' ||
      parsed.status === 'incomplete' ||
      (parsed.status === undefined && Array.isArray(parsed.output)))
  )
}

export async function testCodexProviderConnection(
  provider: CodexProviderEndpoint & { model: string },
  apiKey?: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  const { model } = provider
  if (!isCodexProviderModel(model)) {
    throw new CodexProviderError('invalidModel')
  }
  const { baseUrl, key } = await withProviderKey(provider, env, { apiKey }, (baseUrl, key) => ({
    baseUrl,
    key
  }))
  const body = JSON.stringify({
    model,
    input: [{ role: 'user', content: [{ type: 'input_text', text: 'Reply with OK.' }] }],
    stream: true,
    store: false,
    max_output_tokens: 16
  })
  const response = await requestProvider(
    fetchWithNodeEnvProxy,
    baseUrl,
    key,
    'responses',
    AbortSignal.timeout(30_000),
    body
  )
  await requireSuccess(response)
  try {
    const content = await readFetchResponseTextWithinLimit(response, 1024 * 1024)
    const events = content.split(/\r?\n/).filter((line) => line.startsWith('data:'))
    if (
      events.length
        ? events.some((line) => {
            const data = line.slice(5).trim()
            return data !== '[DONE]' && successfulResponse(data)
          })
        : successfulResponse(content)
    ) {
      return
    }
  } catch {
    // JSON parse errors can include a piece of the upstream response.
  }
  throw new CodexProviderError('invalidResponse')
}
