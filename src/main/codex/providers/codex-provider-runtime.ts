import { join } from 'node:path'
import { CodexProviderError } from '#shared/agent-accounts/codex/codex-provider-errors'
import {
  isCodexProviderId,
  isCodexProviderModel,
  resolveCodexProvider,
  validateCodexProvidersSettings,
  type CodexProvider,
  type CodexProvidersSettings
} from '#shared/agent-accounts/codex/codex-providers'
import { getAppEnvironment } from '#shared/app-lifecycle/app-environment'
import { prependCodeCommitHelper } from '../../codecommit/git-remote-codecommit'
import { bindProviderEndpoint, withProviderKey } from './codex-provider-credentials'
import { CODEX_PROVIDER_KEY_ENV } from '../../codex-provider-access/codex-provider-forward'
import { prepareProviderHome } from './codex-provider-home'
import {
  issueProviderAccess,
  providerRelayUrl,
  retireProviderAccess
} from '../../codex-provider-access/codex-provider-relay'
import { withdrawProviderSharing } from './codex-provider-sharing'
import { afterProviderCommit } from '../../codex-provider-access/codex-provider-transaction'

export { withCodexProviderSettingsCommit } from '../../codex-provider-access/codex-provider-transaction'
export { codexProviderHome } from '../../codex-provider-access/codex-provider-paths'
export { CODEX_PROVIDER_KEY_ENV } from '../../codex-provider-access/codex-provider-forward'
export { prepareCodexProviderIntegrations } from './codex-provider-home'
export { stageCodexProviderDaemonRelay } from '../../codex-provider-access/codex-provider-relay'
export {
  clearCodexProviderApiKey,
  hasCodexProviderApiKey,
  saveCodexProviderApiKey,
  withCodexProviderCredentialUpdate
} from './codex-provider-credentials'
export { fetchCodexProviderModels, testCodexProviderConnection } from './codex-provider-models'

export async function bindCodexProvidersSettings(
  settings: CodexProvidersSettings,
  previous?: CodexProvidersSettings
): Promise<void> {
  validateCodexProvidersSettings(settings, previous)
  const providers = new Map(settings.codexProviders?.map((provider) => [provider.id, provider]))
  for (const provider of previous?.codexProviders ?? []) {
    const next = providers.get(provider.id)
    if (!next) {
      await bindProviderEndpoint(provider)
    }
    await afterProviderCommit(`sharing:${provider.id}`, () =>
      withdrawProviderSharing(provider, next)
    )
    if (!next?.enabled || next.apiKeyEnv !== provider.apiKeyEnv) {
      await retireProviderAccess(provider.id)
    }
  }
  for (const provider of providers.values()) {
    await bindProviderEndpoint(provider)
    if (!provider.enabled) {
      await retireProviderAccess(provider.id)
    }
  }
}

const INHERITED_PROVIDER_ENV =
  /^(?:OPENAI_|AZURE_OPENAI_|CHATGPT_|CODEX_|ORCAX?_CODEX_|AGENTS_HOME$|BASH_ENV$|BASH_FUNC_|ENV$|ZDOTDIR$|XDG_(?:CONFIG|DATA|STATE|CACHE)_HOME$|HOME$|USERPROFILE$|NO_PROXY$|NODE_(?:OPTIONS|PATH)$|BUN_OPTIONS$|LD_PRELOAD$|DYLD_INSERT_LIBRARIES$|ORCA_AGENT_HOOK_ROOT$)/i
const CREDENTIAL_ENV =
  /(?:^|_)(?:API|MCP)_KEY$|^(?:OPENAI|AZURE_OPENAI|CHATGPT|CODEX|ORCAX?_CODEX|CLAUDE|ANTHROPIC|GEMINI|OPENROUTER|DEEPSEEK|MISTRAL|GROQ|XAI)_.*(?:TOKEN|SECRET|PASSWORD|KEY)$/i

function isolatedEnvironment(
  input: NodeJS.ProcessEnv,
  settings: CodexProvidersSettings,
  home: string,
  userHome: string,
  key: string,
  token: string
): { env: Record<string, string>; envToDelete: string[] } {
  const references = new Set<string>()
  const remove = new Set(['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_KEY', 'ORCA_CODEX_HOME'])
  for (const provider of settings.codexProviders ?? []) {
    if (provider.apiKeyEnv) {
      references.add(provider.apiKeyEnv.toUpperCase())
      remove.add(provider.apiKeyEnv)
    }
  }
  const credentials = new Set([key])
  const entries = [...Object.entries(process.env), ...Object.entries(input)]
  for (const [name, value] of entries) {
    if ((references.has(name.toUpperCase()) || CREDENTIAL_ENV.test(name)) && value) {
      credentials.add(value)
    }
  }
  const sensitive = [...credentials].filter((value) => value.length >= 8)
  const containsSecret = (value: string) =>
    credentials.has(value) || sensitive.some((secret) => value.includes(secret))
  for (const [name, value] of entries) {
    if (
      INHERITED_PROVIDER_ENV.test(name) ||
      CREDENTIAL_ENV.test(name) ||
      references.has(name.toUpperCase()) ||
      (value && containsSecret(value))
    ) {
      remove.add(name)
    }
  }
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(input)) {
    if (value !== undefined && !remove.has(name)) {
      env[name] = value
    }
  }
  const oldBypass = input.NO_PROXY ?? input.no_proxy
  const bypass = oldBypass && !containsSecret(oldBypass) ? `${oldBypass},127.0.0.1` : '127.0.0.1'
  if (env.ORCA_PANE_KEY && env.ORCA_AGENT_HOOK_PORT) {
    env.ORCA_AGENT_HOOK_ROOT = join(getAppEnvironment().getPath('home'), '.orca')
  }
  Object.assign(env, {
    HOME: userHome,
    USERPROFILE: userHome,
    CODEX_HOME: home,
    CODEX_SQLITE_HOME: home,
    NO_PROXY: bypass,
    ...(process.platform === 'win32' ? {} : { no_proxy: bypass }),
    [CODEX_PROVIDER_KEY_ENV]: token
  })
  return { env, envToDelete: [...remove].filter((name) => !Object.hasOwn(env, name)) }
}

export async function prepareCodexProviderLaunch(
  settings: CodexProvidersSettings,
  id: string,
  env: NodeJS.ProcessEnv,
  model?: string,
  workspace?: string
): Promise<{
  home: string
  env: Record<string, string>
  envToDelete: string[]
  args: string[]
  reservedMcpNames: ReadonlySet<string> | null
  provider: CodexProvider
}> {
  const provider = isCodexProviderId(id) && resolveCodexProvider(settings, id)
  if (!provider) {
    throw new CodexProviderError('unavailable')
  }
  validateCodexProvidersSettings({ codexProviders: settings.codexProviders })
  if (
    model !== undefined &&
    (!isCodexProviderModel(model) || (model !== provider.model && !provider.models.includes(model)))
  ) {
    throw new CodexProviderError('modelUnavailable')
  }
  return withProviderKey(provider, env, { launch: true }, async (baseUrl, key) => {
    const url = await providerRelayUrl(provider.id)
    const { home, userHome, args, reservedMcpNames } = await prepareProviderHome(
      provider,
      url,
      workspace
    )
    const token = await issueProviderAccess(provider, baseUrl, key)
    const isolated = isolatedEnvironment(env, settings, home, userHome, key, token)
    await prependCodeCommitHelper(isolated.env)
    return {
      home,
      args,
      reservedMcpNames,
      provider,
      ...isolated
    }
  })
}
