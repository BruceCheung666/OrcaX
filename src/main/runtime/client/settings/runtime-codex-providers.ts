import { CodexProviderError } from '../../../../shared/agent-accounts/codex/codex-provider-errors'
import {
  codexProviderBaseUrl,
  resolveCodexProvider,
  validateCodexProvidersSettings,
  type CodexProvidersSettings
} from '../../../../shared/agent-accounts/codex/codex-providers'
import type {
  CodexProviderReply,
  CodexProviderRequest
} from '../../../../shared/rpc-contract/agent-launch/codex-provider-params'
import {
  bindCodexProvidersSettings,
  clearCodexProviderApiKey,
  codexProviderHome,
  fetchCodexProviderModels,
  hasCodexProviderApiKey,
  testCodexProviderConnection,
  withCodexProviderCredentialUpdate,
  withCodexProviderSettingsCommit
} from '../../../codex/providers/codex-provider-runtime'
import type { RuntimeStore } from '../../construction/runtime-store-contract'

type Store = Pick<RuntimeStore, 'getSettings' | 'updateSettingsAndFlush'>
type Change = Extract<CodexProviderRequest, { type: 'save' | 'default' | 'remove' }>

let pendingChange = Promise.resolve()

export async function manageCodexProviders(
  store: Store,
  request: CodexProviderRequest
): Promise<CodexProviderReply> {
  if (request.type === 'test' || request.type === 'models') {
    await pendingChange
    const settings = store.getSettings()
    const previous = settings.codexProviders?.find((provider) => provider.id === request.id)
    if (
      previous &&
      codexProviderBaseUrl(previous.baseUrl) !== codexProviderBaseUrl(request.baseUrl)
    ) {
      throw new CodexProviderError('addressChanged')
    }
    if (previous && !previous.enabled) {
      throw new CodexProviderError('unavailable')
    }
    if (
      !request.apiKey &&
      !request.apiKeyEnv &&
      (!resolveCodexProvider(settings, request.id) || previous?.apiKeyEnv)
    ) {
      throw new CodexProviderError('keyMissing')
    }
  }
  switch (request.type) {
    case 'models':
      return { imported: await fetchCodexProviderModels(request, request.apiKey) }
    case 'test':
      await testCodexProviderConnection(request, request.apiKey)
      return {}
    case 'directory':
      return { directory: codexProviderHome(request.id) }
    case 'default':
    case 'remove':
    case 'save': {
      // Serialize credential changes and durable settings commits across desktop windows.
      const change = pendingChange.then(() => applyProviderChange(store, request))
      pendingChange = change.then(
        () => {},
        () => {}
      )
      return change
    }
  }
}

async function applyProviderChange(store: Store, request: Change): Promise<CodexProviderReply> {
  if (!store.updateSettingsAndFlush) {
    throw new CodexProviderError('saveUnavailable')
  }
  const previous = store.getSettings()
  const providers = previous.codexProviders ?? []
  const next: Required<CodexProvidersSettings> = {
    codexProviders: [...providers],
    defaultCodexProviderId: previous.defaultCodexProviderId ?? null
  }
  if (request.type === 'default') {
    next.defaultCodexProviderId = request.id
  } else if (request.type === 'remove') {
    if (!providers.some((row) => row.id === request.id)) {
      throw new CodexProviderError('unavailable')
    }
    next.codexProviders = providers.filter((row) => row.id !== request.id)
    if (next.defaultCodexProviderId === request.id) {
      next.defaultCodexProviderId = null
    }
  } else {
    const provider = {
      ...request.provider,
      baseUrl: codexProviderBaseUrl(request.provider.baseUrl)
    }
    const index = providers.findIndex((row) => row.id === provider.id)
    if ((index === -1) !== request.create) {
      throw new CodexProviderError('stale')
    }
    if (request.create) {
      next.codexProviders.push(provider)
    } else {
      next.codexProviders[index] = provider
    }
    if (provider.enabled && (request.makeDefault || !providers.length)) {
      next.defaultCodexProviderId = provider.id
    } else if (!provider.enabled && next.defaultCodexProviderId === provider.id) {
      next.defaultCodexProviderId = null
    }
    if (
      !provider.apiKeyEnv &&
      !request.apiKey &&
      (request.create ||
        providers[index]?.apiKeyEnv ||
        (provider.enabled && !(await hasCodexProviderApiKey(provider.id))))
    ) {
      throw new CodexProviderError('keyMissing')
    }
  }
  validateCodexProvidersSettings(next, previous)
  const update = store.updateSettingsAndFlush.bind(store)
  const commit = async () => {
    await bindCodexProvidersSettings(next, previous)
    const saved = await update(next, {
      notifyListeners: true,
      shouldUpdate: (current) =>
        current.codexProviders === previous.codexProviders &&
        current.defaultCodexProviderId === previous.defaultCodexProviderId
    })
    if (
      saved.codexProviders !== next.codexProviders ||
      saved.defaultCodexProviderId !== next.defaultCodexProviderId
    ) {
      throw new CodexProviderError('stale')
    }
    return { settings: next }
  }
  if (request.type === 'save') {
    return withCodexProviderCredentialUpdate(request.provider, request.apiKey, commit)
  }
  const result = await withCodexProviderSettingsCommit(commit)
  if (request.type === 'remove') {
    await clearCodexProviderApiKey(request.id)
  }
  return result
}
