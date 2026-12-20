import {
  accountCodexProviderId,
  type AgentSessionAccountHome
} from '../../agent-session/lifecycle/accounts/agent-session-account-home'
import { isCodexProviderId } from '../../agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../../agent-launch/catalog/agent-destination'

export function validAiVaultProviderBinding(
  agent: unknown,
  id: unknown,
  home?: AgentSessionAccountHome | null
): boolean {
  if (agent !== THIRD_PARTY_CODEX) {
    return id === undefined && accountCodexProviderId(home) === undefined
  }
  return isCodexProviderId(id) && (home === undefined || accountCodexProviderId(home) === id)
}
