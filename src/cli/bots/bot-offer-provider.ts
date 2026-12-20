import { THIRD_PARTY_CODEX } from '../../shared/agent-launch/catalog/agent-destination'
import { BotOfferProviders, botOfferProviderId } from '../../shared/bots/bot-offer-providers'
import type { BotAgent } from '../../shared/bot-types'
import { assertCliProviderAgent, resolveCliCodexProvider } from '../agents/codex-provider'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'

export async function resolveBotOfferProvider(
  client: RuntimeClient,
  agent: BotAgent | undefined,
  selector: string | undefined,
  name: string,
  on?: string
): Promise<{ codexProviderId?: string; providerInstallationId?: string }> {
  assertCliProviderAgent(agent, selector)
  if (agent !== THIRD_PARTY_CODEX) {
    return {}
  }
  if (on === undefined) {
    return { codexProviderId: await resolveCliCodexProvider(client, agent, selector) }
  }
  const { result } = await client.call<{
    providerInstallationId?: string
    codexProviderChoices?: unknown
  }>('bots.agentChoices', { proposedName: name, on })
  const choices = BotOfferProviders.safeParse(result.codexProviderChoices)
  if (!choices.success || !result.providerInstallationId) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'Cannot verify Codex providers on the destination host.'
    )
  }
  const normalized = selector?.trim().normalize('NFKC').toLowerCase()
  const matches = choices.data.providers.filter(
    (p) => p.id === selector || p.name.normalize('NFKC').toLowerCase() === normalized
  )
  if (selector !== undefined && matches.length !== 1) {
    throw new RuntimeClientError(
      'agent_unconfigured',
      'Select a provider by ID or unique name on the destination host.'
    )
  }
  try {
    return {
      codexProviderId: botOfferProviderId(choices.data, matches[0]?.id),
      providerInstallationId: result.providerInstallationId
    }
  } catch {
    throw new RuntimeClientError(
      'agent_unconfigured',
      'Choose an enabled provider or set a default on the destination host.'
    )
  }
}
