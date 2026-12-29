import {
  CUSTOM_AGENT_ID,
  isCustomAgentId,
  type CustomAgentId
} from '../generation/commit-message-agent-spec'
import type { CommitMessageAiSettings } from '../generation/commit-message-ai-types'
import {
  DEFAULT_SOURCE_CONTROL_ACTION_COMMAND_TEMPLATES,
  readSourceControlActionDefault,
  sourceControlCodexBinding,
  type SourceControlActionRecipe
} from './source-control-ai-actions'
import type {
  AiTextOperation,
  SourceControlAiSettings
} from '../settings/source-control-ai-settings-types'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'

export function commandTemplateFromInstruction(instruction: string | null | undefined): string {
  const trimmed = instruction?.trim()
  return trimmed ? ['{basePrompt}', '', trimmed].join('\n') : '{basePrompt}'
}

export function commandTemplateFromOperationInstruction(
  operation: AiTextOperation,
  instruction: string | null | undefined
): string {
  const trimmed = instruction?.trim()
  if (!trimmed) {
    return '{basePrompt}'
  }
  return operation === 'branchName'
    ? [trimmed, '', '{basePrompt}'].join('\n')
    : commandTemplateFromInstruction(trimmed)
}

export function isLegacyBranchInstructionTemplate(
  operation: AiTextOperation,
  instruction: string | null | undefined,
  template: string | null | undefined
): boolean {
  return (
    operation === 'branchName' &&
    Boolean(instruction?.trim()) &&
    template === commandTemplateFromInstruction(instruction)
  )
}

export function actionRecipeFromLegacyCommitMessageAi(legacy: CommitMessageAiSettings): {
  agentId?: TuiAgent | CustomAgentId | null
  codexProviderId?: string
  codexProviderHostKey?: string
  commandInputTemplate: string
} {
  return {
    ...sourceControlCodexBinding(legacy),
    ...(legacy.agentId === null
      ? { agentId: null }
      : isCustomAgentId(legacy.agentId)
        ? { agentId: CUSTOM_AGENT_ID }
        : legacy.agentId
          ? { agentId: legacy.agentId }
          : {}),
    commandInputTemplate: commandTemplateFromInstruction(legacy.customPrompt)
  }
}

export function legacyPromptFromCommandTemplate(
  template: string | undefined,
  fallback: string | undefined
): string {
  const trimmed = template?.trim()
  if (!trimmed || trimmed === '{basePrompt}') {
    return fallback ?? ''
  }
  return trimmed.startsWith('{basePrompt}') ? trimmed.slice('{basePrompt}'.length).trim() : trimmed
}

export function hasActionAgentRecipe<T extends Pick<SourceControlActionRecipe, 'agentId'>>(
  recipe: T
): recipe is T & { agentId: TuiAgent | CustomAgentId | null } {
  return Object.hasOwn(recipe, 'agentId')
}

export function applyLegacyAgentToActionRecipe(
  recipe: SourceControlActionRecipe | undefined,
  agentId: CommitMessageAiSettings['agentId'],
  binding?: Pick<CommitMessageAiSettings, 'agentId' | 'codexProviderId' | 'codexProviderHostKey'>
): SourceControlActionRecipe {
  const { codexProviderId: _provider, codexProviderHostKey: _host, ...rest } = recipe ?? {}
  const next = { ...rest, ...sourceControlCodexBinding(binding) }
  if (agentId === null) {
    next.agentId = null
  } else if (isCustomAgentId(agentId)) {
    next.agentId = CUSTOM_AGENT_ID
  } else if (agentId) {
    next.agentId = agentId
  } else {
    delete next.agentId
  }
  return next
}

export function shouldImportLegacyBranchPrompt(
  base: SourceControlAiSettings,
  projectedLegacy: CommitMessageAiSettings
): boolean {
  const branchRecipe = readSourceControlActionDefault(base.actions, 'branchName')
  const projectedTemplate = commandTemplateFromOperationInstruction(
    'branchName',
    projectedLegacy.customPrompt
  )
  return (
    branchRecipe.commandInputTemplate === undefined ||
    branchRecipe.commandInputTemplate ===
      DEFAULT_SOURCE_CONTROL_ACTION_COMMAND_TEMPLATES.branchName ||
    branchRecipe.commandInputTemplate === projectedTemplate
  )
}

export function shouldImportLegacyBranchAgent(
  base: SourceControlAiSettings,
  projectedLegacy: CommitMessageAiSettings
): boolean {
  const branchRecipe = readSourceControlActionDefault(base.actions, 'branchName')
  return (
    !hasActionAgentRecipe(branchRecipe) ||
    (branchRecipe.agentId === projectedLegacy.agentId &&
      branchRecipe.codexProviderId === projectedLegacy.codexProviderId &&
      branchRecipe.codexProviderHostKey === projectedLegacy.codexProviderHostKey)
  )
}
