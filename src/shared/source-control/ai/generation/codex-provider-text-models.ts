import {
  isGlobalAiTextAction,
  type AiTextActionId,
  type SourceControlActionRecipe
} from '../recipes/source-control-ai-actions'
import type { CommitMessageAiSettings } from './commit-message-ai-types'
import type {
  SourceControlAiModelChoice,
  SourceControlAiSettings,
  RepoSourceControlAiOverrides
} from '../settings/source-control-ai-settings-types'
import { THIRD_PARTY_CODEX } from '../../../agent-launch/catalog/agent-destination'
import {
  codexProviderModelOptions,
  resolveCodexProvider,
  type CodexProvider,
  type CodexProvidersSettings
} from '../../../agent-accounts/codex/codex-providers'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import type { CommitMessageAgentCapability } from './commit-message-agent-spec'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from './commit-message-host-key'

export function codexTextProvider(
  settings: CodexProvidersSettings & { disabledTuiAgents?: readonly TuiAgent[] },
  id?: string
): CodexProvider | null {
  return settings.disabledTuiAgents?.includes(THIRD_PARTY_CODEX)
    ? null
    : resolveCodexProvider(settings, id)
}

export function codexTextCapability(provider: CodexProvider): CommitMessageAgentCapability {
  const models = codexProviderModelOptions(provider).map((model) => ({
    id: model.id,
    label: model.label,
    isDefault: model.isDefault,
    thinkingLevels: model.efforts.map(({ value, label }) => ({ id: value, label })),
    defaultThinkingLevel: model.defaultEffort,
    supportsFastMode: model.supportsFastMode
  }))
  return {
    id: THIRD_PARTY_CODEX,
    label: 'Third-party Codex',
    modelSource: 'dynamic',
    models,
    defaultModelId: provider.model
  }
}

// A repository's settings live on its owner. Client-side global picks also need the host's identity.
export function codexTextModelKey(providerId: string): `codex-third-party:${string}` {
  return `${THIRD_PARTY_CODEX}:${providerId}`
}

export function codexTextEffortKey(
  providerId: string,
  model: string,
  hostKey = LOCAL_COMMIT_MESSAGE_HOST_KEY
): string {
  return JSON.stringify([THIRD_PARTY_CODEX, hostKey, providerId, model])
}

export function codexTextModelPick(
  choice: SourceControlAiModelChoice | undefined,
  providerId: string,
  hostKey?: string
): string | undefined {
  return choice?.selectedModelByAgentByHost?.[hostKey ?? LOCAL_COMMIT_MESSAGE_HOST_KEY]?.[
    codexTextModelKey(providerId)
  ]
}

export function codexTextEffortPick(
  choice: SourceControlAiModelChoice | undefined,
  providerId: string,
  model: string,
  hostKey?: string
): string | undefined {
  return choice?.selectedThinkingByModel?.[codexTextEffortKey(providerId, model, hostKey)]
}

export function resolveCodexTextSelection(input: {
  settings: CodexProvidersSettings & { disabledTuiAgents?: readonly TuiAgent[] }
  source: SourceControlAiSettings
  legacy?: CommitMessageAiSettings
  repoOverrides?: RepoSourceControlAiOverrides | null
  operation: AiTextActionId
  hostKey: string
  recipe: Pick<SourceControlActionRecipe, 'agentId' | 'codexProviderId' | 'codexProviderHostKey'>
}) {
  const { settings, source, legacy, repoOverrides, operation, hostKey, recipe } = input
  const localRecipe = !isGlobalAiTextAction(operation)
    ? repoOverrides?.actionOverrides?.[operation]
    : undefined
  const pinned = recipe.agentId === THIRD_PARTY_CODEX
  if (pinned && !recipe.codexProviderId) {
    return { ok: false, reason: 'codexProviderUnavailable' } as const
  }
  // A runtime may have a different provider with the same ID as the desktop.
  if (
    pinned &&
    localRecipe?.agentId === undefined &&
    (recipe.codexProviderHostKey ?? LOCAL_COMMIT_MESSAGE_HOST_KEY) !== hostKey
  ) {
    return { ok: false, reason: 'codexProviderWrongHost' } as const
  }
  const provider = codexTextProvider(settings, pinned ? recipe.codexProviderId : undefined)
  if (!provider) {
    return { ok: false, reason: 'codexProviderUnavailable' } as const
  }
  const repo = !isGlobalAiTextAction(operation)
    ? repoOverrides?.modelOverridesByOperation?.[operation]
    : undefined
  const global = source.modelOverridesByOperation?.[operation]
  const id = provider.id
  const modelId =
    codexTextModelPick(repo, id) ??
    codexTextModelPick(global, id, hostKey) ??
    codexTextModelPick(source, id, hostKey) ??
    codexTextModelPick(legacy, id, hostKey) ??
    provider.model
  const model = codexTextCapability(provider).models.find((row) => row.id === modelId)
  if (!model) {
    return { ok: false, reason: 'codexProviderOptions' } as const
  }
  const effort =
    codexTextEffortPick(repo, id, modelId) ??
    codexTextEffortPick(global, id, modelId, hostKey) ??
    codexTextEffortPick(source, id, modelId, hostKey) ??
    codexTextEffortPick(legacy, id, modelId, hostKey)
  const thinkingLevel =
    effort && model.thinkingLevels?.some((level) => level.id === effort)
      ? effort
      : model.defaultThinkingLevel
  return {
    ok: true,
    params: {
      codexProviderId: id,
      ...(hostKey !== LOCAL_COMMIT_MESSAGE_HOST_KEY ? { codexProviderHostKey: hostKey } : {}),
      model: modelId,
      ...(thinkingLevel ? { thinkingLevel } : {})
    }
  } as const
}
