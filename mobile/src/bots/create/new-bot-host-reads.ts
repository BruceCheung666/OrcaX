// What New bot asks the chosen computer: its agent choices, and its Orca account.
import { THIRD_PARTY_CODEX } from '../../../../src/shared/agent-launch/catalog/agent-destination'
import { isCodexProviderId } from '../../../../src/shared/agent-accounts/codex/codex-providers'
import { BotOfferProviders } from '../../../../src/shared/bots/bot-offer-providers'
import { supportsCodexProviders } from '../../agents/mobile-codex-providers'
import {
  hostStatusProbe,
  readProbedHostCapabilities
} from '../../transport/connection/host-status-probe-operations'
import * as z from 'zod'
import {
  forgetSettledBotOfferRead,
  sharedBotOfferRead,
  type BotOfferReadEntry
} from '../../../../src/shared/bots/requests/bot-offer-agent-read-cache'
import type { BotNewChatAgent } from '../../../../src/shared/bots/settings/bot-agent-choices'
import {
  BOT_AGENTS,
  BOT_NEW_AGENT_PRIORITY,
  isBotAgent,
  type BotAgent
} from '../../../../src/shared/bot-types'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

const legacyAgents = BOT_AGENTS.filter((agent) => agent !== THIRD_PARTY_CODEX)
const botAgentChoicesRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'bots.agent-choices',
    method: 'bots.agentChoices',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'bot-agent-choices',
      z
        .looseObject({
          // A teammate's share connection is answered only `newChatAgents`.
          agents: z.array(z.string()).optional(),
          defaultAgent: z.unknown().optional(),
          unavailable: z.record(z.string(), z.string()).optional().catch(undefined),
          codexProviderChoices: BotOfferProviders.optional().catch(undefined),
          newChatAgents: z
            .array(
              z.object({
                agent: z.string(),
                codexProviderId: z.string().refine(isCodexProviderId).optional(),
                codexProviderName: z.string().min(1).max(64).optional(),
                unavailable: z.string().optional()
              })
            )
            .optional()
            .catch(undefined)
        })
        .transform(
          ({
            agents,
            defaultAgent,
            unavailable,
            newChatAgents,
            codexProviderChoices
          }): NewBotAgentChoices => {
            const newChat = newChatAgents
              ? {
                  newChatAgents: newChatAgents.filter((row) =>
                    row.agent === THIRD_PARTY_CODEX
                      ? row.unavailable || (row.codexProviderId && row.codexProviderName)
                      : row.codexProviderId === undefined
                  )
                }
              : {}
            if (!agents) {
              return { agents: [...legacyAgents], failed: true, ...newChat }
            }
            // A newer host's agent this build can't name or draw is left out.
            const known = BOT_AGENTS.filter((agent) => agents.includes(agent))
            // An older host sends no default: pick as the host's New bot does, not by display order.
            const picked =
              known.find((agent) => agent === defaultAgent) ??
              BOT_NEW_AGENT_PRIORITY.find((agent) => known.includes(agent))
            return {
              agents: known,
              ...(codexProviderChoices && { codexProviderChoices }),
              defaultAgent: picked,
              unavailable: Object.fromEntries(
                BOT_AGENTS.flatMap((agent) =>
                  unavailable?.[agent] === undefined ? [] : [[agent, unavailable[agent]]]
                )
              ),
              ...newChat
            }
          }
        )
    )
  })
)

export type NewBotAgentChoices = {
  agents: BotAgent[]
  codexProviderChoices?: BotOfferProviders
  /** The agent the host's own New bot picks first; an older host's is inferred the same way. */
  defaultAgent?: BotAgent
  /** The host couldn't say what New bot offers; `agents` is then every agent. */
  failed?: true
  /** Why each agent the host can't run as it is now can't (one among `agents` it would only
   *  install first included): its New bot reason, `off` when turned off. Older hosts don't say. */
  unavailable?: Partial<Record<BotAgent, string>>
  /** What the host's + menu offers for a new chat (`hostNewChatAgents`): only the agents enabled
   *  there, each unavailable one with why, a newer host's agent this build can't name included.
   *  Older hosts don't say. */
  newChatAgents?: BotNewChatAgent<string, string>[]
}

/** The agents the host's own New bot offers there. A host that can't say (an older build, a failed
 *  read) keeps every agent, as the desktop keeps a failed check choosable. */
export async function readNewBotAgentChoices(client: RpcClient): Promise<NewBotAgentChoices> {
  try {
    const choices = botAgentChoicesRead.interpret(await botAgentChoicesRead.request(client))
    if (
      !choices.agents.includes(THIRD_PARTY_CODEX) &&
      !choices.newChatAgents?.some((row) => row.agent === THIRD_PARTY_CODEX)
    ) {
      return choices
    }
    const supported = await hostStatusProbe
      .request(client)
      .then(readProbedHostCapabilities)
      .then(supportsCodexProviders)
      .catch(() => false)
    if (!supported) {
      return {
        ...choices,
        agents: choices.agents.filter((agent) => agent !== THIRD_PARTY_CODEX),
        defaultAgent: choices.defaultAgent === THIRD_PARTY_CODEX ? undefined : choices.defaultAgent,
        newChatAgents: choices.newChatAgents?.filter((row) => row.agent !== THIRD_PARTY_CODEX),
        codexProviderChoices: undefined
      }
    }
    return choices
  } catch {
    return { agents: [...legacyAgents], failed: true }
  }
}

const offerChoiceReads = new WeakMap<RpcClient, BotOfferReadEntry<NewBotAgentChoices>>()

/** The computer's New bot agent choices for offer cards, read once for all of them; a card already
 *  `ready` shares a failed read too. */
export function readOfferAgentChoices(
  client: RpcClient,
  ready = false
): Promise<NewBotAgentChoices> {
  return sharedBotOfferRead(
    offerChoiceReads,
    client,
    () => readNewBotAgentChoices(client),
    (choices) => !choices.failed,
    Date.now,
    ready
  )
}

/** Drops the kept answer when it is still the specific settled `stale` answer. */
export function forgetOfferAgentChoices(client: RpcClient, stale: NewBotAgentChoices): void {
  forgetSettledBotOfferRead(offerChoiceReads, client, stale)
}

/** The agents the host's + menu offers a side chat with a bot on `ownAgent`; null when the host
 *  can't say. A host older than that list gives those New bot can start there as they are, leaving
 *  out one turned off or one that would install first, but not the bot's own unless it is turned
 *  off; the oldest, which don't say why, give New bot's list. */
export async function readHostNewChatAgents(
  client: RpcClient,
  ownAgent: string
): Promise<BotNewChatAgent<string, string>[] | null> {
  const choices = await readNewBotAgentChoices(client)
  if (choices.newChatAgents) {
    return choices.newChatAgents
  }
  if (choices.failed) {
    return null
  }
  const startable = choices.agents.flatMap((agent) =>
    agent !== THIRD_PARTY_CODEX && choices.unavailable?.[agent] === undefined ? [{ agent }] : []
  )
  const ownOff = isBotAgent(ownAgent) && choices.unavailable?.[ownAgent] === 'off'
  return ownOff ||
    ownAgent === THIRD_PARTY_CODEX ||
    startable.some(({ agent }) => agent === ownAgent)
    ? startable
    : [{ agent: ownAgent }, ...startable]
}

const orcaAccountStatusRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'orca-account.status',
    method: 'orcaAccount.status',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'orca-account-status',
      z.looseObject({ state: z.string(), email: z.string().optional() })
    )
  })
)

/** The host's Orca sign-in, as its status says it; null when it can't say (an older host, a failed read). */
export async function readOrcaAccount(
  client: RpcClient
): Promise<{ state: string; email?: string } | null> {
  try {
    return orcaAccountStatusRead.interpret(await orcaAccountStatusRead.request(client))
  } catch {
    return null
  }
}

/** The account a host is signed in to, or null when it isn't (or can't say). */
export async function readSignedInEmail(client: RpcClient): Promise<string | null> {
  const account = await readOrcaAccount(client)
  return account?.state === 'signed-in' && account.email ? account.email : null
}
