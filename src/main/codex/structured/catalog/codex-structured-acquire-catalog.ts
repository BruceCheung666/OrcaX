import { thirdPartyCodexModelCatalog } from './codex-third-party-model-catalog'
import type {
  CodexStructuredSessionAdapterDeps,
  CodexStructuredLaunch
} from '../session-lifecycle/codex-structured-session-state'
import type { CodexSessionCatalogAccess } from './codex-session-catalog-access'
import { agentModelCatalogSessionAccess } from '../../../native-chat/agent-model-catalog/agent-model-catalog-fingerprint'
import { CODEX_STRUCTURED_AGENT } from '../launch/codex-structured-agent-definition'

export function codexAcquireCatalogAccess(
  deps: Pick<
    CodexStructuredSessionAdapterDeps,
    'modelCatalog' | 'readModelCatalog' | 'demandModelCatalog' | 'codexProviderSettings'
  >,
  launch: Pick<CodexStructuredLaunch, 'codexHome' | 'codexProviderId'>,
  sessionId?: string
): CodexSessionCatalogAccess | undefined {
  const id = launch.codexProviderId
  if (id) {
    const read = thirdPartyCodexModelCatalog(deps.codexProviderSettings)
    return { accountHomePath: launch.codexHome ?? undefined, read: () => read(id) }
  }
  const access = agentModelCatalogSessionAccess(
    deps.modelCatalog,
    CODEX_STRUCTURED_AGENT,
    launch.codexHome
  )
  const demand = deps.demandModelCatalog
  return access && sessionId
    ? {
        ...access,
        ...(deps.readModelCatalog
          ? {
              read: (verifiedOnly?: boolean) =>
                deps.readModelCatalog?.(sessionId, verifiedOnly) ?? null
            }
          : {}),
        ...(demand ? { demand: (legacy?: boolean) => demand(sessionId, legacy) } : {})
      }
    : access
}
