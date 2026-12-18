/** Only the reference travels with settings. The execution host supplies its value at spawn. */
export type CodexProfile = {
  id: string
  name: string
  baseUrl: string
  model: string
  models?: string[]
  apiKeyEnv: string
  linked?: {
    provider: string
    configModel: string
    credentials: 'env' | 'auth-json'
    binding: string
  }
}

export type CodexProfilesSettings = { codexProfiles?: CodexProfile[] }

export const CODEX_PROFILE_SECRET_PREFIX = 'ORCAX_CODEX_RELAY_'
export const CODEX_PROFILE_ENV = 'ORCA_CODEX_PROFILE_ID'
export const CODEX_PROFILE_OPTION = 'codexProfileId'
export const MAX_CODEX_PROFILES = 32
export const MAX_CODEX_MODELS = 128

export function isCodexProfileId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[48][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  )
}

export function codexProfileProvider(id: string): string {
  if (!isCodexProfileId(id)) {
    throw new Error('Invalid Codex profile ID.')
  }
  return `orcax_relay_${id.replaceAll('-', '')}`
}

export function isLinkedCodexProfileId(id: string): boolean {
  return isCodexProfileId(id) && id[14] === '8'
}

export function validCodexModel(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,127}$/.test(value) &&
    !/^sk-/i.test(value)
  )
}

export function codexProfileModels(profile: Pick<CodexProfile, 'model' | 'models'>): string[] {
  return [...new Set([profile.model, ...(profile.models ?? [])])]
}

export function selectedCodexModel(profile: CodexProfile, model: unknown): string {
  if (model === undefined) {
    return profile.model
  }
  if (!validCodexModel(model) || !codexProfileModels(profile).includes(model)) {
    throw new Error('Model unavailable for this Codex profile.')
  }
  return model
}

export function linkedCodexKeyAlias(linked: NonNullable<CodexProfile['linked']>): string {
  return `${CODEX_PROFILE_SECRET_PREFIX}${linked.binding.toUpperCase()}_API_KEY`
}

export function codexProfileArgs(id: string, profile?: CodexProfile): string[] {
  if (profile && profile.id !== id) {
    throw new Error('Invalid Codex profile binding.')
  }
  const file = profile?.linked
  if (isLinkedCodexProfileId(id) !== Boolean(file)) {
    throw new Error('Missing Codex profile directory binding.')
  }
  const provider = file ? file.provider : codexProfileProvider(id)
  const args = [
    '-c',
    `model_provider=${provider}`,
    '-c',
    'cli_auth_credentials_store=file',
    '-c',
    'forced_login_method=api'
  ]
  if (file && profile) {
    const parsed = parseCodexProfile(profile)
    if ('problem' in parsed) {
      throw new Error('Invalid Codex provider.')
    }
    // Override the credential source per process, never in the user's TOML.
    const key = linkedCodexKeyAlias(file)
    const target = `model_providers.${provider}.`
    args.push(
      '-c',
      `${target}env_key=${key}`,
      '-c',
      `${target}requires_openai_auth=false`,
      '-c',
      `${target}base_url=${parsed.profile.baseUrl}`,
      '-c',
      `shell_environment_policy.set.${key}=unavailable`
    )
  }
  return args
}

export function providerBaseUrl(value: string): string | null {
  if (!/^https?:\/\//i.test(value) || /[\s\p{Cc}\p{Cf}\\?#@]/u.test(value) || value.length > 2048) {
    return null
  }
  try {
    const url = new URL(value)
    if (
      url.username ||
      url.password ||
      (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    ) {
      return null
    }
    const base = url.href.replace(/\/+$/, '')
    return /\/responses$/i.test(base) ? null : base
  } catch {
    return null
  }
}

export type CodexProfileProblem = keyof CodexProfile | 'duplicate' | 'limit'

export function parseCodexProfile(
  value: unknown,
  others: readonly CodexProfile[] = []
): { profile: CodexProfile } | { problem: CodexProfileProblem } {
  if (!value || typeof value !== 'object' || !('id' in value) || !isCodexProfileId(value.id)) {
    return { problem: 'id' }
  }
  const field = (item: unknown): string => (typeof item === 'string' ? item.trim() : '')
  const name = field('name' in value && value.name)
  if (
    !name ||
    name.length > 64 ||
    isCodexProfileId(name.toLowerCase()) ||
    /[\p{Cc}\p{Cf}]/u.test(name)
  ) {
    return { problem: 'name' }
  }
  const baseUrl = providerBaseUrl(field('baseUrl' in value && value.baseUrl))
  if (!baseUrl) {
    return { problem: 'baseUrl' }
  }
  const model = field('model' in value && value.model)
  if (!validCodexModel(model)) {
    return { problem: 'model' }
  }
  const modelList = 'models' in value ? value.models : undefined
  if (
    modelList !== undefined &&
    (!Array.isArray(modelList) ||
      modelList.length > MAX_CODEX_MODELS ||
      !modelList.every(validCodexModel))
  ) {
    return { problem: 'models' }
  }
  const models = codexProfileModels({ model, models: modelList })
  if (models.length > MAX_CODEX_MODELS) {
    return { problem: 'models' }
  }
  const apiKeyEnv = field('apiKeyEnv' in value && value.apiKeyEnv)
  const raw = 'linked' in value ? value.linked : undefined
  let linked: CodexProfile['linked']
  if (isLinkedCodexProfileId(value.id) || raw !== undefined) {
    if (
      !isLinkedCodexProfileId(value.id) ||
      !raw ||
      typeof raw !== 'object' ||
      !(
        'provider' in raw &&
        typeof raw.provider === 'string' &&
        /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(raw.provider) &&
        !/^(openai|ollama|lmstudio)$/i.test(raw.provider)
      ) ||
      !('credentials' in raw && (raw.credentials === 'env' || raw.credentials === 'auth-json')) ||
      !('configModel' in raw && validCodexModel(raw.configModel)) ||
      !(
        'binding' in raw &&
        typeof raw.binding === 'string' &&
        /^[a-f0-9]{32}$/.test(raw.binding)
      ) ||
      !/^https?:\/\/[a-zA-Z0-9_.:/~-]+$/.test(baseUrl)
    ) {
      return { problem: 'linked' }
    }
    linked = {
      provider: raw.provider,
      credentials: raw.credentials,
      configModel: raw.configModel,
      binding: raw.binding
    }
  }
  if (
    linked?.credentials === 'auth-json'
      ? apiKeyEnv !== ''
      : !/^[A-Z][A-Z0-9_]{0,118}_API_KEY$/.test(apiKeyEnv) ||
        /^(?:OPENAI|CHATGPT|AZURE_OPENAI|ORCA|ORCAX)_|^CODEX_API_KEY$/.test(apiKeyEnv)
  ) {
    return { problem: 'apiKeyEnv' }
  }
  if (
    others.some((item) => item.id === value.id || item.name.toLowerCase() === name.toLowerCase())
  ) {
    return { problem: 'duplicate' }
  }
  if (others.length >= MAX_CODEX_PROFILES) {
    return { problem: 'limit' }
  }
  return {
    profile: {
      id: value.id,
      name,
      baseUrl,
      model,
      apiKeyEnv,
      ...(models.length > 1 ? { models } : {}),
      ...(linked ? { linked } : {})
    }
  }
}

export function normalizeCodexProfiles(value: unknown): CodexProfile[] {
  if (!Array.isArray(value)) {
    return []
  }
  const profiles: CodexProfile[] = []
  const items = value.slice(0, MAX_CODEX_PROFILES)
  const ids = items.map((item) => item?.id)
  for (const item of items) {
    // The order of a corrupt settings file must not choose a credential for a saved conversation.
    if (ids.indexOf(item?.id) !== ids.lastIndexOf(item?.id)) {
      continue
    }
    const parsed = parseCodexProfile(item, profiles)
    if ('profile' in parsed) {
      profiles.push(parsed.profile)
    }
  }
  return profiles
}

export function validatedCodexProfiles(value: unknown): CodexProfile[] {
  const profiles = normalizeCodexProfiles(value)
  if (!Array.isArray(value) || profiles.length !== value.length) {
    throw new Error('Invalid Codex profiles.')
  }
  return profiles
}

export type CodexProfileMutation =
  | { type: 'save-codex-profile'; profile: CodexProfile; create: boolean }
  | { type: 'remove-codex-profile'; id: string }

export function updateCodexProfiles(
  profiles: readonly CodexProfile[],
  mutation: CodexProfileMutation
): CodexProfile[] {
  const id = mutation.type === 'remove-codex-profile' ? mutation.id : mutation.profile.id
  const index = profiles.findIndex((profile) => profile.id === id)
  const create = mutation.type === 'save-codex-profile' && mutation.create
  if (!isCodexProfileId(id) || create !== (index === -1)) {
    throw new Error('Codex profile changed. Reopen settings and try again.')
  }
  const others = profiles.filter((profile) => profile.id !== id)
  if (mutation.type === 'remove-codex-profile') {
    return others
  }
  const parsed = parseCodexProfile(mutation.profile, others)
  if ('problem' in parsed) {
    throw new Error('Invalid Codex profile.')
  }
  others.splice(create ? others.length : index, 0, parsed.profile)
  return others
}
