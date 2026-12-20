import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import {
  resolveCodexProvider,
  codexProviderModelOptions,
  type CodexProvidersSettings
} from '../../../../shared/agent-accounts/codex/codex-providers'
import { codexProviderHome } from '../../providers/codex-provider-paths'
import type { ConfiguredModelCatalog } from '../../../native-chat/agent-model-catalog/agent-model-catalog-discovery'
import { agentModelCatalogFingerprint } from '../../../native-chat/agent-model-catalog/agent-model-catalog-fingerprint'

/** The settings on the execution host are authoritative, including after edits and removals. */
export function thirdPartyCodexModelCatalog(
  settings: (() => CodexProvidersSettings) | undefined
): ConfiguredModelCatalog {
  return (id) => {
    const provider = resolveCodexProvider(settings?.() ?? {}, id)
    if (!provider) {
      return null
    }
    const models = codexProviderModelOptions(provider)
    const at = Date.now()
    const fingerprint = agentModelCatalogFingerprint({
      agent: THIRD_PARTY_CODEX,
      accountHome: { kind: THIRD_PARTY_CODEX, codexProviderId: provider.id },
      folder: codexProviderHome(provider.id),
      wslDistro: null
    })
    return {
      agent: THIRD_PARTY_CODEX,
      fingerprint,
      discovered: { models, origin: 'probe', complete: true, at },
      live: null,
      configured: { modelId: provider.model, at },
      models,
      origin: 'probe',
      fetchedAt: at,
      verifiedAt: at
    }
  }
}
