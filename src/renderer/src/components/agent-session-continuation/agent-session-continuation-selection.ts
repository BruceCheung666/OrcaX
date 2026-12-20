import type { AgentSessionContinuationRequest } from '../../../../shared/agent-session/conversation-context/agent-session-continuation'
import type { AgentPickerDraft } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import type { useAgentMenuObservation } from '../agent/launch-menu/use-new-tab-agent-menu-rows'
import {
  isTuiAgent,
  TUI_AGENT_CONFIG
} from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import type { CodexProvidersSettings } from '../../../../shared/agent-accounts/codex/codex-providers'

export function isContinuationAgentAllowed(
  agent: TuiAgent,
  sourceAgent: TuiAgent | null | undefined,
  avoidSourceAgent = false,
  providers?: CodexProvidersSettings,
  sourceProviderId?: string
): boolean {
  if (!avoidSourceAgent || !sourceAgent) {
    return true
  }
  if (agent === THIRD_PARTY_CODEX) {
    return Boolean(
      providers?.codexProviders?.some(
        (provider) =>
          provider.enabled &&
          (sourceAgent !== THIRD_PARTY_CODEX ||
            (sourceProviderId && provider.id !== sourceProviderId))
      )
    )
  }
  // Official Codex and each third-party provider have independent quotas despite sharing a CLI.
  return (
    sourceAgent === THIRD_PARTY_CODEX ||
    TUI_AGENT_CONFIG[agent].expectedProcess !== TUI_AGENT_CONFIG[sourceAgent].expectedProcess
  )
}

export function chooseInitialContinuationAgent(args: {
  availableAgents: TuiAgent[]
  automaticAgents: readonly TuiAgent[]
  sourceAgent: TuiAgent | null
  defaultAgent: unknown
}): TuiAgent | null {
  if (args.sourceAgent && args.availableAgents.includes(args.sourceAgent)) {
    return args.sourceAgent
  }
  if (isTuiAgent(args.defaultAgent) && args.availableAgents.includes(args.defaultAgent)) {
    return args.defaultAgent
  }
  return args.automaticAgents[0] ?? null
}

export function continuationPickerSelection({
  request,
  currentPick,
  observation,
  pickable,
  excludedCodexProviderId
}: {
  request: AgentSessionContinuationRequest | null
  currentPick: {
    agent: TuiAgent
    surface?: AgentPickerDraft['surface']
    draft?: AgentPickerDraft
  } | null
  observation: Pick<
    ReturnType<typeof useAgentMenuObservation>,
    'selectionFor' | 'detection' | 'preferences'
  >
  pickable: TuiAgent[]
  excludedCodexProviderId?: string
}) {
  const source = request?.source
  const {
    preferences: settings,
    detection: { detectedIds }
  } = observation
  const selectedAgent =
    currentPick?.agent ??
    chooseInitialContinuationAgent({
      availableAgents: pickable,
      automaticAgents: pickable.filter((agent) => detectedIds?.includes(agent)),
      sourceAgent: request?.avoidSourceAgent ? null : (request?.source.sourceAgent ?? null),
      defaultAgent: settings.defaultTuiAgent
    })
  const keepSource =
    !currentPick &&
    !request?.avoidSourceAgent &&
    selectedAgent === THIRD_PARTY_CODEX &&
    source?.sourceAgent === THIRD_PARTY_CODEX
  const codexProviderId =
    selectedAgent === THIRD_PARTY_CODEX
      ? keepSource
        ? source.codexProviderId
        : (currentPick?.draft?.codexProviderId ?? settings.defaultCodexProviderId ?? undefined)
      : undefined
  const selection = observation.selectionFor(
    selectedAgent,
    currentPick?.surface,
    undefined,
    codexProviderId
  )
  const destinationReady =
    selection.ready &&
    (selectedAgent !== THIRD_PARTY_CODEX ||
      (pickable.includes(selectedAgent) &&
        !!codexProviderId &&
        codexProviderId !== excludedCodexProviderId))
  const value: AgentPickerDraft | undefined =
    currentPick?.draft ??
    (keepSource && codexProviderId
      ? {
          agent: THIRD_PARTY_CODEX,
          codexProviderId,
          surface: selection.choice?.route === 'structured-native-chat' ? 'chat' : 'terminal',
          choices: {}
        }
      : undefined)

  return { selectedAgent, codexProviderId, selection, destinationReady, value }
}
