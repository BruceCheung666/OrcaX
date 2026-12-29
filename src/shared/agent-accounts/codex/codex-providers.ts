import type { AgentSessionModelOption } from '../../agent-session/options/model-catalog/agent-session-model-option'
import { orderEffortLevels } from '../../agent-session/options/view/effort-level-order'
import { CodexProviderError } from './codex-provider-errors'

export type CodexProviderModelCapabilities = {
  id: string
  efforts?: string[]
  defaultEffort?: string
  serviceTiers?: string[]
}

export type CodexProvider = {
  id: string
  name: string
  enabled: boolean
  baseUrl: string
  model: string
  models: string[]
  modelCapabilities?: CodexProviderModelCapabilities[]
  apiKeyEnv?: string
  shareInstructions?: boolean
  shareSkills?: boolean
}

export type CodexProvidersSettings = {
  codexProviders?: CodexProvider[]
  defaultCodexProviderId?: string | null
}

export type CodexProviderEndpoint = Pick<CodexProvider, 'id' | 'baseUrl' | 'apiKeyEnv'>
export type CodexProviderModels = {
  models: string[]
  modelCapabilities: CodexProviderModelCapabilities[]
}

export const MAX_CODEX_PROVIDER_MODELS = 2048
export const CODEX_PROVIDER_EFFORTS: readonly string[] = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
  'persistent'
]
export const CODEX_PROVIDER_SERVICE_TIERS: readonly string[] = ['priority', 'fast', 'flex']

export function isCodexProviderId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value) &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)$/.test(value)
  )
}

export function isCodexProviderModel(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,191}$/.test(value) &&
    !value.includes('..') &&
    !value.includes('//') &&
    !/(?:^|[/:])sk-/i.test(value)
  )
}

export function isCodexProviderLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname)
}

export function codexProviderBaseUrl(value: string): string {
  const address =
    typeof value === 'string' &&
    value.length <= 2048 &&
    /^https?:\/\/([a-z0-9.-]+|\[[a-f0-9:.]+\])(?::\d+)?(?:\/[a-z0-9._~+/-]*)?$/i.exec(value)
  if (
    !address ||
    /\/(?:\.{1,2}|sk-[^/]*)(?:\/|$)/i.test(value) ||
    /\/(?:responses(?:\/compact)?|chat\/completions|models)\/*$/i.test(value)
  ) {
    throw new CodexProviderError('invalidUrl')
  }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new CodexProviderError('invalidUrl')
  }
  // Reject ambiguous IPv4 spellings and malformed DNS before comparing addresses or looking up a key.
  const host = url.hostname
  if (
    (url.protocol !== 'https:' && !isCodexProviderLoopback(host)) ||
    url.port === '0' ||
    (!host.startsWith('[') &&
      (host !== address[1].toLowerCase() ||
        host.length > 253 ||
        !host.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))))
  ) {
    throw new CodexProviderError('invalidUrl')
  }
  return url.href.replace(/\/+$/, '')
}

export function validateCodexProviderEndpoint(provider: CodexProviderEndpoint): void {
  if (!isCodexProviderId(provider?.id)) {
    throw new CodexProviderError('invalidId')
  }
  codexProviderBaseUrl(provider.baseUrl)
  const key = provider.apiKeyEnv
  if (
    key !== undefined &&
    (typeof key !== 'string' ||
      !/^[a-zA-Z_][a-zA-Z0-9_]{0,127}$/.test(key) ||
      /^(?:ORCAX?|ORCAD|OPENAI|AZURE_OPENAI|CHATGPT|CODEX|NODE|SSH|AWS|GITHUB|GIT|DYLD|LD)_/i.test(
        key
      ) ||
      /^(?:HOME|USERPROFILE|PATH|SHELL|ENV|BASH_ENV|ZDOTDIR|(?:NO|HTTP|HTTPS|ALL)_PROXY|__proto__|constructor|prototype)$/i.test(
        key
      ))
  ) {
    throw new CodexProviderError('invalidKeyEnv')
  }
}

function onlyFields(value: object, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key))
}

function validChoices(values: string[] | undefined, allowed: readonly string[]): boolean {
  return (
    values === undefined ||
    (Array.isArray(values) &&
      values.length <= allowed.length &&
      new Set(values).size === values.length &&
      values.every((value) => allowed.includes(value)))
  )
}

const providerFields: (keyof CodexProvider)[] = [
  'id',
  'name',
  'enabled',
  'baseUrl',
  'model',
  'models',
  'modelCapabilities',
  'apiKeyEnv',
  'shareInstructions',
  'shareSkills'
]

export function validateCodexProvider(provider: CodexProvider): void {
  validateCodexProviderEndpoint(provider)
  if (
    !onlyFields(provider, providerFields) ||
    typeof provider.enabled !== 'boolean' ||
    (provider.shareInstructions !== undefined && typeof provider.shareInstructions !== 'boolean') ||
    (provider.shareSkills !== undefined && typeof provider.shareSkills !== 'boolean')
  ) {
    throw new CodexProviderError('invalidSettings')
  }
  const { name, model, models, modelCapabilities } = provider
  if (
    typeof name !== 'string' ||
    !name ||
    name.length > 64 ||
    name.trim() !== name ||
    /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name) ||
    /^sk-/i.test(name)
  ) {
    throw new CodexProviderError('invalidName')
  }
  if (
    !isCodexProviderModel(model) ||
    !Array.isArray(models) ||
    models.length > MAX_CODEX_PROVIDER_MODELS ||
    !models.every(isCodexProviderModel) ||
    new Set(models).size !== models.length
  ) {
    throw new CodexProviderError('invalidModels')
  }
  if (modelCapabilities === undefined) {
    return
  }
  const remaining = new Set([model, ...models])
  if (
    !Array.isArray(modelCapabilities) ||
    modelCapabilities.length > remaining.size ||
    !modelCapabilities.every(
      (row) =>
        row &&
        onlyFields(row, ['id', 'efforts', 'defaultEffort', 'serviceTiers']) &&
        remaining.delete(row.id) &&
        validChoices(row.efforts, CODEX_PROVIDER_EFFORTS) &&
        validChoices(row.serviceTiers, CODEX_PROVIDER_SERVICE_TIERS) &&
        (row.defaultEffort === undefined ||
          (row.efforts ?? CODEX_PROVIDER_EFFORTS).includes(row.defaultEffort))
    )
  ) {
    throw new CodexProviderError('invalidCapabilities')
  }
}

export function validateCodexProvidersSettings(
  settings: CodexProvidersSettings,
  previous?: CodexProvidersSettings
): void {
  const { codexProviders = [], defaultCodexProviderId } = settings
  if (!Array.isArray(codexProviders)) {
    throw new CodexProviderError('invalidList')
  }
  const selectors = new Set<string>()
  const prior = new Map(previous?.codexProviders?.map((provider) => [provider.id, provider]))
  for (const provider of codexProviders) {
    validateCodexProvider(provider)
    const name = provider.name.normalize('NFKC').trim().toLowerCase()
    if (selectors.has(provider.id) || selectors.has(name)) {
      throw new CodexProviderError('duplicate')
    }
    selectors.add(provider.id)
    selectors.add(name)
    const original = prior.get(provider.id)
    if (
      original &&
      codexProviderBaseUrl(original.baseUrl) !== codexProviderBaseUrl(provider.baseUrl)
    ) {
      throw new CodexProviderError('addressChanged')
    }
  }
  if (
    defaultCodexProviderId != null &&
    !codexProviders.some((p) => p.enabled && p.id === defaultCodexProviderId)
  ) {
    throw new CodexProviderError('invalidDefault')
  }
}

export function resolveCodexProvider(
  settings: CodexProvidersSettings,
  id?: string | null
): CodexProvider | null {
  const target = id ?? settings.defaultCodexProviderId
  if (!isCodexProviderId(target) || !Array.isArray(settings.codexProviders)) {
    return null
  }
  const matches = settings.codexProviders.filter((provider) => provider?.id === target)
  return matches.length === 1 && matches[0]?.enabled === true ? matches[0] : null
}

function choice(value: string): { value: string; label: string } {
  const label =
    value === 'xhigh'
      ? 'Extra high'
      : value === 'priority'
        ? 'Fast'
        : value.charAt(0).toUpperCase() + value.slice(1)
  return { value, label }
}

export function codexProviderModelOptions(provider: CodexProvider): AgentSessionModelOption[] {
  const capabilities = new Map(provider.modelCapabilities?.map((row) => [row.id, row]))
  return [...new Set([provider.model, ...provider.models])].map((id) => {
    const row = capabilities.get(id)
    const serviceTiers = row?.serviceTiers?.map(choice)
    return {
      id,
      label: id,
      isDefault: id === provider.model,
      efforts: orderEffortLevels(row?.efforts?.map(choice) ?? []),
      ...(row?.efforts === undefined ? { effortsKnown: false as const } : {}),
      ...(row?.defaultEffort ? { defaultEffort: row.defaultEffort } : {}),
      declaredDefaultEffort: row?.defaultEffort ?? null,
      ...(serviceTiers
        ? { serviceTiers, supportsFastMode: serviceTiers.some((tier) => tier.label === 'Fast') }
        : {})
    }
  })
}
