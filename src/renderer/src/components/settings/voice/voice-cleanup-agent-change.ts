import type { VoiceSettings } from '../../../../../shared/speech/speech-types'
import type { SourceControlAiSettingsInput } from '../../../../../shared/source-control/ai/source-control-ai-operation-resolution'
import { resolveDictationCleanupDestination } from '../../../../../shared/speech/dictation/dictation-cleanup'
import { normalizeSourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings'
import {
  setSourceControlActionDefault,
  type SourceControlActionRecipe
} from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { CUSTOM_AGENT_ID } from '../../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'

type VoiceCleanupAgentChangeInput = {
  settings: SourceControlAiSettingsInput
  voiceSettings: Pick<VoiceSettings, 'aiCleanup' | 'aiCleanupConsentAgent'>
  selection: string | null
  codexProviderId?: string
}

type VoiceCleanupAgentChangePlan =
  | {
      kind: 'confirm'
      destination: NonNullable<ReturnType<typeof resolveDictationCleanupDestination>>
    }
  | { kind: 'save' }
  | { kind: 'unavailable' }

export function dictationCleanupActionAgentId(
  selection: string | null
): SourceControlActionRecipe['agentId'] {
  return selection === null || isTuiAgent(selection) ? selection : CUSTOM_AGENT_ID
}

export function planVoiceCleanupAgentChange({
  settings,
  voiceSettings,
  selection,
  codexProviderId
}: VoiceCleanupAgentChangeInput): VoiceCleanupAgentChangePlan {
  if (voiceSettings.aiCleanup !== true) {
    return { kind: 'save' }
  }
  const config = normalizeSourceControlAiSettings(
    settings.sourceControlAi,
    settings.commitMessageAi
  )
  const actionAgentId = dictationCleanupActionAgentId(selection)
  const destination = resolveDictationCleanupDestination({
    ...settings,
    sourceControlAi: {
      ...config,
      actions: setSourceControlActionDefault(config.actions, 'dictationCleanup', {
        ...(codexProviderId ? { codexProviderId } : {}),
        agentId: actionAgentId
      })
    }
  })
  if (!destination) {
    return { kind: 'unavailable' }
  }
  if (destination.consentKey !== voiceSettings.aiCleanupConsentAgent) {
    return { kind: 'confirm', destination }
  }
  return { kind: 'save' }
}
