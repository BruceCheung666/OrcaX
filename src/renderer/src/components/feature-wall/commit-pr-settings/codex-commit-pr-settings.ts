import {
  codexTextCapability,
  codexTextEffortKey,
  codexTextEffortPick,
  codexTextModelKey,
  codexTextModelPick,
  codexTextProvider
} from '../../../../../shared/source-control/ai/generation/codex-provider-text-models'
import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import type { CommitMessageAiSettings } from '../../../../../shared/source-control/ai/generation/commit-message-ai-types'
import type { AgentPickerDraft } from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

export function legacyCodexTextCapability(
  settings: GlobalSettings | null,
  config: CommitMessageAiSettings
) {
  const pinned = config.agentId === THIRD_PARTY_CODEX
  const provider =
    settings &&
    (!pinned || (config.codexProviderHostKey ?? 'local') === 'local') &&
    codexTextProvider(settings, pinned ? (config.codexProviderId ?? '') : undefined)
  return provider ? codexTextCapability(provider) : undefined
}

export function legacyCodexTextConfig(
  settings: GlobalSettings,
  current: CommitMessageAiSettings,
  draft?: AgentPickerDraft
): CommitMessageAiSettings | null {
  const id = draft?.codexProviderId
  const provider = id && codexTextProvider(settings, id)
  if (!draft || !id || !provider) {
    return null
  }
  const models = { ...current.selectedModelByAgentByHost?.local }
  const key = codexTextModelKey(id)
  const selectedThinkingByModel = { ...current.selectedThinkingByModel }
  if (draft.textChanges?.includes('model')) {
    if (draft.choices.model) {
      models[key] = draft.choices.model
    } else {
      delete models[key]
    }
  }
  const model = models[key] ?? provider.model
  if (draft.textChanges?.includes('effort')) {
    const effort = draft.choices.options?.effort
    const effortKey = codexTextEffortKey(id, model)
    if (effort) {
      selectedThinkingByModel[effortKey] = effort
    } else {
      delete selectedThinkingByModel[effortKey]
    }
  }
  return {
    ...current,
    agentId: THIRD_PARTY_CODEX,
    codexProviderId: id,
    codexProviderHostKey: undefined,
    selectedModelByAgentByHost: { ...current.selectedModelByAgentByHost, local: models },
    selectedThinkingByModel
  }
}

export function legacyCodexTextSelection(config: CommitMessageAiSettings, id?: string) {
  const model = id && codexTextModelPick(config, id)
  const effort = id && model && codexTextEffortPick(config, id, model)
  return {
    ...config,
    selectedModelByAgent: { [THIRD_PARTY_CODEX]: model },
    selectedThinkingByModel: effort && model ? { [model]: effort } : {}
  }
}
