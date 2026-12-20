import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import { CodexProviderError } from '../../../../shared/agent-accounts/codex/codex-provider-errors'
import { isBotAgent, type Bot } from '../../../../shared/bot-types'
import {
  BotAgentSetupSchema,
  botAgentSetup,
  botAutomationSetup,
  sameBotDestination
} from '../../../../shared/bots/bot-agent-setup'
import { isBotGroupMemberSession } from '../../../../shared/bots/bot-group'
import { botHome } from '../../../../shared/bots/bot-home-of'
import type {
  Automation,
  AutomationBotTarget
} from '../../../../shared/automations/automation-definition'
import {
  readAgentSessionRecordStore,
  resolveLineageRunningSession
} from '../../orchestration/addressing/session-lineage/structured-session-lineage'

type BotRunDestination = Pick<Automation, 'agentId' | 'codexProviderId'> & {
  bot: AutomationBotTarget
}

function validateProviderSetup(target: AutomationBotTarget): void {
  const setup = target.agentSetup
  if (
    (setup?.agent === THIRD_PARTY_CODEX || setup?.codexProviderId !== undefined) &&
    (target.runsIn !== 'new' || !BotAgentSetupSchema.safeParse(setup).success)
  ) {
    throw new CodexProviderError('invalidId')
  }
}

/** A chat owns its provider. A new conversation snapshots a third-party bot's setup at save time. */
export function botAutomationDestination(
  target: AutomationBotTarget,
  bot: Bot,
  requestedId?: string
): BotRunDestination {
  validateProviderSetup(target)
  const setup = botAutomationSetup(target, bot)
  if (target.runsIn === 'chat') {
    const sessionId =
      target.chat?.sessionId ?? botHome(bot, target.home ? { accountId: target.home } : 'owner')
    const store = readAgentSessionRecordStore()
    const chat = sessionId && resolveLineageRunningSession(store, sessionId)
    if (
      chat &&
      chat.kind !== 'unverifiable' &&
      (chat.record.provider === THIRD_PARTY_CODEX ||
        chat.record.codexProviderId !== undefined ||
        setup.agent === THIRD_PARTY_CODEX)
    ) {
      const { provider: agentId, codexProviderId } = chat.record
      if (
        chat.kind !== 'here' ||
        !isBotAgent(agentId) ||
        (agentId !== THIRD_PARTY_CODEX && codexProviderId !== undefined)
      ) {
        throw new CodexProviderError('unavailable')
      }
      if (requestedId !== undefined && codexProviderId !== requestedId) {
        throw new CodexProviderError('invalidId')
      }
      if (agentId === THIRD_PARTY_CODEX && !codexProviderId) {
        throw new CodexProviderError('unavailable')
      }
      return { agentId, codexProviderId, bot: target }
    }
    // A group member can receive its first message before it has a session.
    if (
      sessionId &&
      setup.agent === THIRD_PARTY_CODEX &&
      (!isBotGroupMemberSession(sessionId) ||
        !store ||
        store.isSessionUnreadable?.(sessionId) ||
        store.getRecord(sessionId))
    ) {
      throw new CodexProviderError('unavailable')
    }
  }
  if (setup.agent === THIRD_PARTY_CODEX && !setup.own && !setup.codexProviderId) {
    throw new CodexProviderError('unavailable')
  }
  if (
    requestedId !== undefined &&
    setup.codexProviderId !== requestedId &&
    (!setup.own || setup.codexProviderId !== undefined)
  ) {
    throw new CodexProviderError('invalidId')
  }
  const pinned = target.runsIn === 'new' && setup.agent === THIRD_PARTY_CODEX
  return {
    agentId: setup.agent,
    codexProviderId: setup.codexProviderId ?? requestedId,
    bot: pinned ? { ...target, agentSetup: botAgentSetup(setup) } : target
  }
}

/** Background synchronization and unrelated edits keep the saved destination, even if the bot changed. */
export function botAutomationUpdateDestination(
  current: BotRunDestination,
  patch: AutomationBotTarget | undefined,
  bot: Bot,
  requestedId?: string
): BotRunDestination {
  const target = patch ?? current.bot
  validateProviderSetup(target)
  const previous = current.bot.agentSetup
  const next = target.agentSetup
  const same =
    current.bot.botId === target.botId &&
    current.bot.runsIn === target.runsIn &&
    current.bot.chat?.sessionId === target.chat?.sessionId &&
    ((!previous && !next) || (previous && next && sameBotDestination(previous, next)))
  if (
    same &&
    (current.agentId === THIRD_PARTY_CODEX ||
      current.codexProviderId !== undefined ||
      bot.agent === THIRD_PARTY_CODEX)
  ) {
    if (requestedId !== undefined && requestedId !== current.codexProviderId) {
      if (target.runsIn !== 'new' || current.agentId !== THIRD_PARTY_CODEX || patch?.agentSetup) {
        throw new CodexProviderError('invalidId')
      }
      return {
        agentId: current.agentId,
        codexProviderId: requestedId,
        bot: { ...target, agentSetup: { agent: THIRD_PARTY_CODEX, codexProviderId: requestedId } }
      }
    }
    if (
      current.agentId === THIRD_PARTY_CODEX &&
      (!current.codexProviderId ||
        (next &&
          (next.agent !== current.agentId || next.codexProviderId !== current.codexProviderId)))
    ) {
      throw new CodexProviderError('unavailable')
    }
    return { agentId: current.agentId, codexProviderId: current.codexProviderId, bot: target }
  }
  return botAutomationDestination(target, bot, requestedId)
}
