import type { TuiAgent } from './tui-agent'
import {
  isCodexProviderId,
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../agent-accounts/codex/codex-providers'

export const THIRD_PARTY_CODEX = 'codex-third-party' as const

export type AgentDestination =
  | { agent: typeof THIRD_PARTY_CODEX; codexProviderId: string }
  | { agent: Exclude<TuiAgent, typeof THIRD_PARTY_CODEX>; codexProviderId?: never }

export function isCodexAgent(agent: unknown): agent is 'codex' | typeof THIRD_PARTY_CODEX {
  return agent === 'codex' || agent === THIRD_PARTY_CODEX
}

export function validSessionDestination(agent: unknown, codexProviderId: unknown): boolean {
  return agent === THIRD_PARTY_CODEX
    ? isCodexProviderId(codexProviderId)
    : codexProviderId === undefined
}

export function agentDestinationKey(agent: string, codexProviderId?: string | null): string {
  return agent === THIRD_PARTY_CODEX ? `${agent}:${codexProviderId ?? ''}` : agent
}

/** Resolve defaults at creation only. Stored destinations must always supply their original ID. */
export function bindAgentDestination(
  settings: CodexProvidersSettings,
  agent: TuiAgent,
  codexProviderId?: string
): AgentDestination {
  if (agent !== THIRD_PARTY_CODEX) {
    if (codexProviderId !== undefined) {
      throw new Error('Only Third-party Codex accepts a Codex provider.')
    }
    return { agent }
  }
  const provider = resolveCodexProvider(settings, codexProviderId)
  if (!provider) {
    throw new Error(
      codexProviderId === undefined
        ? 'Select a Codex provider or set an enabled default on the execution host.'
        : 'This Codex provider is missing or disabled on the execution host.'
    )
  }
  return { agent, codexProviderId: provider.id }
}

/** CLI names are resolved once on the execution host, and only the resulting ID travels further. */
export function resolveCodexProviderSelector(
  settings: CodexProvidersSettings,
  selector: string
): string {
  const providers = settings.codexProviders ?? []
  const name = selector.trim().normalize('NFKC').toLowerCase()
  const matches = providers.filter(
    (p) => p.id === selector || p.name.normalize('NFKC').toLowerCase() === name
  )
  if (matches.length !== 1 || !matches[0]?.enabled) {
    throw new Error('Select an enabled Codex provider by ID or unique name on the execution host.')
  }
  return matches[0].id
}
