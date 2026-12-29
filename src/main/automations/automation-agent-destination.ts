import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  bindAgentDestination,
  THIRD_PARTY_CODEX
} from '#shared/agent-launch/catalog/agent-destination'
import { CodexProviderError } from '#shared/agent-accounts/codex/codex-provider-errors'
import {
  resolveCodexProvider,
  type CodexProvidersSettings
} from '#shared/agent-accounts/codex/codex-providers'
import type { Automation, AutomationUpdateInput } from '#shared/automations/automation-definition'
import { BotAgentSetupSchema } from '#shared/bots/settings/bot-agent-setup'

type AutomationDestination = Pick<Automation, 'agentId' | 'codexProviderId' | 'bot'>

/** Only the first choice can inherit the host default. An omitted ID in an edit keeps the binding. */
export function bindAutomationDestination(
  settings: CodexProvidersSettings,
  input: AutomationUpdateInput,
  current?: AutomationDestination
): AutomationDestination {
  const agent = input.agentId ?? current?.agentId
  if (!agent) {
    throw new Error('Choose an automation agent.')
  }
  const target = input.bot ?? current?.bot
  const own = target?.agentSetup
  const thirdParty =
    agent === THIRD_PARTY_CODEX ||
    own?.agent === THIRD_PARTY_CODEX ||
    own?.codexProviderId !== undefined
  if (thirdParty && own && (own.agent !== agent || !BotAgentSetupSchema.safeParse(own).success)) {
    throw new Error('Invalid bot automation agent setup.')
  }
  if (
    own?.codexProviderId !== undefined &&
    input.codexProviderId !== undefined &&
    own.codexProviderId !== input.codexProviderId
  ) {
    throw new CodexProviderError('invalidId')
  }
  const saved = agent === THIRD_PARTY_CODEX && current?.agentId === agent
  const explicitId = input.codexProviderId ?? input.bot?.agentSetup?.codexProviderId
  if (
    saved &&
    explicitId === undefined &&
    (!current.codexProviderId || (own && own.codexProviderId !== current.codexProviderId))
  ) {
    throw new CodexProviderError('unavailable')
  }
  const { codexProviderId } = bindAgentDestination(
    settings,
    agent,
    explicitId ?? (saved ? current.codexProviderId : undefined)
  )
  return {
    agentId: agent,
    ...(codexProviderId ? { codexProviderId } : {}),
    ...(target && codexProviderId && own
      ? { bot: { ...target, agentSetup: { ...own, codexProviderId } } }
      : {})
  }
}

export function automationProviderAvailable(
  settings: CodexProvidersSettings,
  automation: AutomationDestination
): boolean {
  const { agentId, codexProviderId, bot } = automation
  const own = bot?.agentSetup
  if (agentId !== THIRD_PARTY_CODEX) {
    return (
      codexProviderId === undefined &&
      own?.agent !== THIRD_PARTY_CODEX &&
      own?.codexProviderId === undefined
    )
  }
  return (
    !!codexProviderId &&
    !!resolveCodexProvider(settings, codexProviderId) &&
    (!own ||
      (own.agent === agentId &&
        own.codexProviderId === codexProviderId &&
        BotAgentSetupSchema.safeParse(own).success))
  )
}

export function assertAutomationProvider(
  runtime: { parts: { host: Pick<OrcaRuntimeService['parts']['host'], 'requireStore'> } },
  automation: AutomationDestination
): void {
  const settings =
    automation.agentId === THIRD_PARTY_CODEX ? runtime.parts.host.requireStore().getSettings() : {}
  if (!automationProviderAvailable(settings, automation)) {
    throw new CodexProviderError('unavailable')
  }
}
