import type { AgentModelCatalogStore } from '../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import type { AgentModelCatalogSessionAccess } from '../../../native-chat/agent-model-catalog/agent-model-catalog-lister'

type ReadCatalog = (verifiedOnly?: boolean) => ReturnType<AgentModelCatalogStore['get']>
export type CodexSessionCatalogAccess =
  | { accountHomePath?: string; read: ReadCatalog; demand?: never }
  | (AgentModelCatalogSessionAccess & {
      read?: ReadCatalog
      demand?: (legacy?: boolean) => Promise<unknown>
    })
