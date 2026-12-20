import { isCodexProviderId } from '../agent-accounts/codex/codex-providers'
import { agentDestinationKey, THIRD_PARTY_CODEX } from '../agent-launch/catalog/agent-destination'
// The agent and launch a bot automation's new conversations start on, and how a save compares them.
import * as z from 'zod'
import type { AutomationBotTarget } from '../automation-bot-target'
import { BOT_AGENTS, type Bot } from '../bot-types'
import { BotLaunchSchema } from './bot-launch'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/** An agent with the launch that belongs to it; a launch never rides into another agent. */
export const BotAgentSetupSchema = lazyZodSchema(() =>
  z
    .strictObject({
      agent: z.enum(BOT_AGENTS),
      codexProviderId: z.string().refine(isCodexProviderId).optional(),
      launch: BotLaunchSchema.optional()
    })
    .refine((setup) => setup.codexProviderId === undefined || setup.agent === THIRD_PARTY_CODEX)
)

export type BotAgentSetup = z.infer<typeof BotAgentSetupSchema>

export type BotDestination = Pick<Bot, 'agent' | 'codexProviderId'>

export function sameBotDestination(left: BotDestination, right: BotDestination): boolean {
  return (
    agentDestinationKey(left.agent, left.codexProviderId) ===
    agentDestinationKey(right.agent, right.codexProviderId)
  )
}

export function botAgentSetup(bot: BotAgentSetup): BotAgentSetup {
  return {
    agent: bot.agent,
    ...(bot.codexProviderId !== undefined ? { codexProviderId: bot.codexProviderId } : {}),
    ...(bot.launch ? { launch: bot.launch } : {})
  }
}

function launchKey(setup: BotAgentSetup | undefined): string {
  const options = Object.entries(setup?.launch?.options ?? {}).sort(([a], [b]) =>
    a.localeCompare(b)
  )
  return JSON.stringify([
    setup?.agent ?? null,
    setup?.codexProviderId ?? null,
    setup?.launch?.model ?? null,
    options
  ])
}

export function sameBotAgentSetup(
  left: BotAgentSetup | undefined,
  right: BotAgentSetup | undefined
): boolean {
  return launchKey(left) === launchKey(right)
}

/**
 * What a bot automation's runs start on: its own setup for runs in a new conversation, else the
 * bot's. A stored setup this build can't read (an agent since held back) falls back to the bot's.
 */
export function botAutomationSetup(
  target: Pick<AutomationBotTarget, 'runsIn' | 'agentSetup'>,
  bot: BotAgentSetup
): BotAgentSetup & { own: boolean } {
  const own = target.runsIn === 'new' ? BotAgentSetupSchema.safeParse(target.agentSetup) : null
  if (own?.success) {
    return { ...own.data, own: true }
  }
  if (
    target.agentSetup?.agent === THIRD_PARTY_CODEX ||
    target.agentSetup?.codexProviderId !== undefined
  ) {
    return { agent: THIRD_PARTY_CODEX, own: true }
  }
  return { ...botAgentSetup(bot), own: false }
}

/** The bot as a conversation on `setup` runs it: same folder, identity, memory and connectors. An
 *  explicit setup replaces the launch, on the bot's own agent too. */
export function botOnSetup<B extends BotAgentSetup>(bot: B, setup: BotAgentSetup): B {
  return {
    ...bot,
    agent: setup.agent,
    codexProviderId: setup.codexProviderId,
    launch: setup.launch
  }
}

export function chatRunAgentSetupRefusal(): string {
  return "A run in a chat continues on that chat's agent, so --agent, --codex-provider, --model and --effort need --runs-in new."
}
