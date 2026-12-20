import type { BotRunFields } from './bot-run-message-body'
import {
  applyBotUpdates,
  type BotCreateParams,
  type BotHostUpdates
} from '../../shared/rpc-contract/bots-params'
import type { Bot } from '../../shared/bot-types'
import { CodexProviderError } from '../../shared/agent-accounts/codex/codex-provider-errors'
import {
  isCodexProviderId,
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../shared/agent-accounts/codex/codex-providers'
import {
  bindAgentDestination,
  THIRD_PARTY_CODEX
} from '../../shared/agent-launch/catalog/agent-destination'
import type { BotDestination } from '../../shared/bots/bot-agent-setup'

/** A new selection can inherit this host's default. Existing bots always need their own provider. */
export function botProviderBinding(
  settings: CodexProvidersSettings,
  selection: Partial<BotDestination> & Pick<BotCreateParams, 'fromOffer'>,
  current?: BotDestination
): { codexProviderId?: string } {
  const agent = selection.agent ?? current?.agent ?? 'claude'
  const saved = current?.agent === THIRD_PARTY_CODEX && agent === THIRD_PARTY_CODEX
  const id = selection.codexProviderId ?? (saved ? current.codexProviderId : undefined)
  if (
    ((saved || (selection.fromOffer && agent === THIRD_PARTY_CODEX)) && !id) ||
    (!selection.agent && current?.codexProviderId && current.agent !== THIRD_PARTY_CODEX)
  ) {
    throw new CodexProviderError('unavailable')
  }
  const { codexProviderId } = bindAgentDestination(settings, agent, id)
  return codexProviderId ? { codexProviderId } : {}
}

/** A queued run can outlive the provider in its chat, or be replayed after the bot was edited. */
export function assertBotRunDestination(
  record: { provider: string; codexProviderId?: string },
  saved: { agentId?: string; codexProviderId?: string },
  settings?: CodexProvidersSettings
): void {
  const { codexProviderId } = saved
  if (
    record.provider === THIRD_PARTY_CODEX ||
    saved.agentId === THIRD_PARTY_CODEX ||
    record.codexProviderId !== undefined ||
    codexProviderId !== undefined
  ) {
    if (
      record.provider !== THIRD_PARTY_CODEX ||
      (saved.agentId !== undefined && saved.agentId !== THIRD_PARTY_CODEX) ||
      !isCodexProviderId(codexProviderId) ||
      record.codexProviderId !== codexProviderId ||
      (settings && !resolveCodexProvider(settings, codexProviderId))
    ) {
      throw new CodexProviderError('unavailable')
    }
  }
}

export function applyBoundBotUpdates(
  settings: CodexProvidersSettings,
  bot: Bot,
  updates: BotHostUpdates
): Bot {
  const binding =
    updates.agent !== undefined ||
    updates.codexProviderId !== undefined ||
    updates.launch !== undefined
      ? botProviderBinding(settings, updates, bot)
      : {}
  return {
    ...applyBotUpdates(bot, { ...updates, ...binding }),
    updatedAt: Date.now()
  }
}

export function botRunDestination(run?: BotRunFields) {
  return run?.automationRun?.automation ?? (run?.agentId || run?.codexProviderId ? run : undefined)
}

export function botStartDestination(
  settings: () => CodexProvidersSettings,
  bot: BotDestination,
  run?: BotRunFields
) {
  const current = bot.agent === THIRD_PARTY_CODEX ? settings() : {}
  const destination = botRunDestination(run)
  if (destination) {
    assertBotRunDestination(
      { provider: bot.agent, codexProviderId: bot.codexProviderId },
      destination,
      current
    )
  }
  return botProviderBinding(current, {}, bot)
}
