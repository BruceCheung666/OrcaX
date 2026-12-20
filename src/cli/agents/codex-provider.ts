import {
  resolveCodexProviderSelector,
  THIRD_PARTY_CODEX
} from '../../shared/agent-launch/catalog/agent-destination'
import {
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../shared/agent-accounts/codex/codex-providers'
import { AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY } from '../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import type { RuntimeStatus } from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'

export function assertCliProviderAgent(agent: string | undefined, selector?: string): void {
  if (selector !== undefined && agent !== THIRD_PARTY_CODEX) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--codex-provider requires --agent codex-third-party.'
    )
  }
}

export function cliProviderId(settings: CodexProvidersSettings | null, selector?: string): string {
  if (!settings?.codexProviders) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'Update OrcaX on the execution host to select a Codex provider.'
    )
  }
  try {
    const id = selector === undefined ? undefined : resolveCodexProviderSelector(settings, selector)
    const provider = resolveCodexProvider(settings, id)
    if (!provider) {
      throw new Error('Select an enabled Codex provider or set a default on the execution host.')
    }
    return provider.id
  } catch (cause) {
    throw new RuntimeClientError(
      'agent_unconfigured',
      cause instanceof Error ? cause.message : 'Invalid Codex provider.'
    )
  }
}

export async function resolveCliCodexProvider(
  client: RuntimeClient,
  agent: string | undefined,
  selector?: string,
  capabilities?: readonly string[]
): Promise<string | undefined> {
  assertCliProviderAgent(agent, selector)
  if (agent !== THIRD_PARTY_CODEX) {
    return undefined
  }
  const available =
    capabilities ?? (await client.call<RuntimeStatus>('status.get')).result.capabilities
  if (!available?.includes(AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY)) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'Update OrcaX on the execution host to launch Third-party Codex.'
    )
  }
  const response = await client.call<{ settings: CodexProvidersSettings }>(
    'settings.getAgentLaunch'
  )
  return cliProviderId(response.result.settings, selector)
}
