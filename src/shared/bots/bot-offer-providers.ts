import { lazyZodSchema } from '../schema/lazy-zod-schema'
import * as z from 'zod'
import { isCodexProviderId } from '../agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../agent-launch/catalog/agent-destination'
import { CodexProviderError } from '../agent-accounts/codex/codex-provider-errors'
import type { BotNewChatAgent } from './settings/bot-agent-choices'

export const BotOfferProviders = lazyZodSchema(() =>
  z.object({
    providers: z.array(
      z.object({
        id: z.string().refine(isCodexProviderId),
        name: z.string().min(1).max(64)
      })
    ),
    defaultCodexProviderId: z.string().refine(isCodexProviderId).optional()
  })
)
export type BotOfferProviders = z.infer<typeof BotOfferProviders>

/** Only public choices for this host's runnable chats may travel in a remote offer preflight. */
export function botOfferProviders(
  chats: BotNewChatAgent[],
  defaultId?: string | null
): BotOfferProviders {
  const providers = chats.flatMap(({ agent, codexProviderId, codexProviderName, unavailable }) =>
    agent === THIRD_PARTY_CODEX && !unavailable && codexProviderId && codexProviderName
      ? [{ id: codexProviderId, name: codexProviderName }]
      : []
  )
  return {
    providers,
    ...(defaultId && providers.some(({ id }) => id === defaultId)
      ? { defaultCodexProviderId: defaultId }
      : {})
  }
}

export function botOfferProviderId(choices: BotOfferProviders | undefined, id?: string): string {
  const selected = id ?? choices?.defaultCodexProviderId
  if (!selected || choices?.providers.filter((provider) => provider.id === selected).length !== 1) {
    throw new CodexProviderError('unavailable')
  }
  return selected
}
