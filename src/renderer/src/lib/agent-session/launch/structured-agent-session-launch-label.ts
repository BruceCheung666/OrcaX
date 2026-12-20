import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'

export function structuredAgentLabel(
  agent: AgentType,
  codexProviderId?: string,
  providerNames?: ReadonlyMap<string, string>
): string {
  const label = getAgentCatalog().find((entry) => entry.id === agent)?.label ?? agent
  return agent === THIRD_PARTY_CODEX && codexProviderId
    ? `${label} · ${providerNames?.get(codexProviderId) ?? codexProviderId}`
    : label
}
