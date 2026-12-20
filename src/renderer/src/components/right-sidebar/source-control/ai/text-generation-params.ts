import { THIRD_PARTY_CODEX } from '../../../../../../shared/agent-launch/catalog/agent-destination'
import {
  codexTextCapability,
  codexTextProvider
} from '../../../../../../shared/source-control/ai/generation/codex-provider-text-models'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from '../../../../../../shared/source-control/ai/generation/commit-message-host-key'
import {
  CUSTOM_AGENT_ID,
  getCommitMessageAgentCapability,
  isCustomAgentId
} from '../../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import type { ResolvedSourceControlAiGenerationParams } from '../../../../../../shared/source-control/ai/source-control-ai-operation-resolution'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'

export type CommitMessageGenerationAgentChoice =
  | ResolvedSourceControlAiGenerationParams['agentId']
  | ''

export function buildCommitMessageGenerationParams(args: {
  agentId: CommitMessageGenerationAgentChoice
  codexProviderId?: string
  discoveryHostKey?: string
  commandTemplate: string
  agentArgs?: string
  baseParams: ResolvedSourceControlAiGenerationParams | null
  settings:
    | Pick<
        GlobalSettings,
        'agentCmdOverrides' | 'codexProviders' | 'defaultCodexProviderId' | 'disabledTuiAgents'
      >
    | null
    | undefined
  customAgentCommand?: string
}): ResolvedSourceControlAiGenerationParams | null {
  if (!args.agentId) {
    return null
  }
  if (isCustomAgentId(args.agentId)) {
    return {
      agentId: CUSTOM_AGENT_ID,
      model: '',
      customPrompt: args.baseParams?.customPrompt,
      commandInputTemplate: args.commandTemplate,
      ...(args.agentArgs !== undefined ? { agentArgs: args.agentArgs } : {}),
      customAgentCommand: args.baseParams?.customAgentCommand ?? args.customAgentCommand ?? ''
    }
  }
  if (args.agentId === THIRD_PARTY_CODEX) {
    const provider =
      args.settings &&
      args.codexProviderId &&
      codexTextProvider(args.settings, args.codexProviderId)
    if (!provider) {
      return null
    }
    const same =
      args.baseParams?.agentId === THIRD_PARTY_CODEX &&
      provider.id === args.baseParams.codexProviderId
    const modelId = (same && args.baseParams?.model) || provider.model
    const model = codexTextCapability(provider).models.find((candidate) => candidate.id === modelId)
    if (!model) {
      return null
    }
    const thinkingLevel = (same && args.baseParams?.thinkingLevel) || model.defaultThinkingLevel
    return {
      agentId: THIRD_PARTY_CODEX,
      codexProviderId: provider.id,
      ...(args.discoveryHostKey && args.discoveryHostKey !== LOCAL_COMMIT_MESSAGE_HOST_KEY
        ? { codexProviderHostKey: args.discoveryHostKey }
        : {}),
      model: modelId,
      ...(thinkingLevel ? { thinkingLevel } : {}),
      commandInputTemplate: args.commandTemplate,
      ...(args.agentArgs !== undefined ? { agentArgs: args.agentArgs } : {})
    }
  }
  const capability = getCommitMessageAgentCapability(args.agentId)
  if (!capability) {
    return null
  }
  const sameResolvedAgent = args.baseParams?.agentId === args.agentId
  const baseModel = sameResolvedAgent ? args.baseParams?.model : undefined
  const usesOrcaDefaultModel = !baseModel || args.baseParams?.usesOrcaDefaultModel === true
  const modelId = baseModel || capability.defaultModelId
  const model = capability.models.find((candidate) => candidate.id === modelId)
  const thinkingLevel =
    sameResolvedAgent && args.baseParams?.thinkingLevel
      ? args.baseParams.thinkingLevel
      : model?.defaultThinkingLevel
  const agentCommandOverride = args.settings?.agentCmdOverrides?.[args.agentId]?.trim()
  const customAgentCommand = args.baseParams?.customAgentCommand ?? args.customAgentCommand
  return {
    agentId: args.agentId,
    model: modelId,
    ...(usesOrcaDefaultModel ? { usesOrcaDefaultModel: true } : {}),
    ...(thinkingLevel ? { thinkingLevel } : {}),
    commandInputTemplate: args.commandTemplate,
    ...(args.agentArgs !== undefined ? { agentArgs: args.agentArgs } : {}),
    ...(customAgentCommand ? { customAgentCommand } : {}),
    ...(agentCommandOverride ? { agentCommandOverride } : {})
  }
}
