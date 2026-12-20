import { dirname, join } from 'node:path'
import { THIRD_PARTY_CODEX } from '../../../shared/agent-launch/catalog/agent-destination'
import { isCodexProviderId } from '../../../shared/agent-accounts/codex/codex-providers'

/** One provider conversation as seen from one execution host; '' is the "none" sentinel so the
 *  UNIQUE index applies to every row. */
export type AgentProviderKey = {
  executionHost: string
  wslDistro: string
  agent: string
  codexProviderId?: string
  providerSessionId: string
  locator: string
}

export function agentIdentityDatabasePath(lastStatusPath: string): string {
  return join(dirname(lastStatusPath), 'agent-identities.db')
}

export function sameProviderKey(left: AgentProviderKey, right: AgentProviderKey): boolean {
  return (
    left.providerSessionId === right.providerSessionId &&
    left.agent === right.agent &&
    left.codexProviderId === right.codexProviderId &&
    left.wslDistro === right.wslDistro &&
    left.locator === right.locator &&
    left.executionHost === right.executionHost
  )
}

/** The existing locator column disambiguates providers for Codex and transcript paths for Pi. */
export function agentProviderKeyBindings(key: AgentProviderKey): string[] {
  const { executionHost, wslDistro, agent, providerSessionId, codexProviderId, locator } = key
  if (
    agent === THIRD_PARTY_CODEX
      ? !isCodexProviderId(codexProviderId)
      : codexProviderId !== undefined
  ) {
    throw new Error('Invalid agent identity binding')
  }
  return [executionHost, wslDistro, agent, providerSessionId, codexProviderId ?? locator]
}

export function agentProviderKeyFromRow(row: Record<string, unknown>): AgentProviderKey | null {
  const agent = String(row.agent)
  if (typeof row.locator !== 'string') {
    return null
  }
  const locator = row.locator
  if (agent === THIRD_PARTY_CODEX && !isCodexProviderId(locator)) {
    return null
  }
  return {
    executionHost: String(row.execution_host),
    wslDistro: String(row.wsl_distro),
    agent,
    providerSessionId: String(row.provider_session_id),
    ...(agent === THIRD_PARTY_CODEX ? { codexProviderId: locator, locator: '' } : { locator })
  }
}
