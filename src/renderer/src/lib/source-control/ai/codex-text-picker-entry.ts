import type { CodexProvidersSettings } from '../../../../../shared/agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import type { AgentPickerEntry } from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import { withCodexProvider } from '../../../../../shared/agent-launch/picker/agent-launch-picker-codex-provider'
import type { SourceControlAiModelChoice } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'
import {
  codexTextModelPick,
  codexTextEffortPick
} from '../../../../../shared/source-control/ai/generation/codex-provider-text-models'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from '../../../../../shared/source-control/ai/generation/commit-message-host-key'

type Binding = { agentId?: string | null; codexProviderId?: string; codexProviderHostKey?: string }

export function codexTextPickerEntry(input: {
  label: string
  settings: CodexProvidersSettings
  global?: Binding
  repo?: Binding
  hostKey?: string
  choice?: SourceControlAiModelChoice
  inherited?: (SourceControlAiModelChoice | undefined)[]
  repoScope?: boolean
}): AgentPickerEntry {
  const {
    label,
    settings,
    choice,
    inherited = [],
    repoScope,
    hostKey = LOCAL_COMMIT_MESSAGE_HOST_KEY
  } = input
  const repoOwned = input.repo?.agentId !== undefined
  const recipe = repoOwned ? input.repo : input.global
  const wrongHost =
    !repoOwned && (recipe?.codexProviderHostKey ?? LOCAL_COMMIT_MESSAGE_HOST_KEY) !== hostKey
  const pinned = recipe?.agentId === THIRD_PARTY_CODEX
  const id = pinned
    ? wrongHost
      ? ''
      : (recipe.codexProviderId ?? '')
    : settings.defaultCodexProviderId
  const entry = withCodexProvider(
    {
      agent: THIRD_PARTY_CODEX,
      label,
      rows: [{ agent: THIRD_PARTY_CODEX, kind: 'cli' }],
      surfaces: ['terminal'],
      defaultSurface: 'terminal',
      terminal: {},
      structured: {},
      arguments: '',
      catalog: { origin: 'unknown' }
    },
    settings,
    id
  )
  const models = entry.catalog.origin !== 'unknown' ? entry.catalog.models : []
  const fallback = inherited
    .map((value) => codexTextModelPick(value, id ?? '', hostKey))
    .find(Boolean)
  const model = models.find((row) => row.id === fallback)?.id ?? entry.terminal.model
  const effortByModel = Object.fromEntries(
    models.map((row) => {
      const effort =
        codexTextEffortPick(choice, id ?? '', row.id, repoScope ? undefined : hostKey) ??
        inherited
          .map((value) => codexTextEffortPick(value, id ?? '', row.id, hostKey))
          .find(Boolean)
      return [row.id, row.efforts.some((opt) => opt.value === effort) ? effort : row.defaultEffort]
    })
  )
  const effort = model && effortByModel[model]
  return {
    ...entry,
    terminal: { model, ...(effort ? { options: { effort } } : {}) },
    textGeneration: {
      effortByModel,
      modelInArguments: false,
      effortInArguments: false,
      modelArgumentsUnrecognized: false,
      effortArgumentsUnrecognized: false,
      effortInModel: false
    }
  }
}
