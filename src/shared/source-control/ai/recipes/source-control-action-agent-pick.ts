import { THIRD_PARTY_CODEX } from '../../../agent-launch/catalog/agent-destination'
import { isTuiAgent } from '../../../agent-launch/catalog/tui-agent-config'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import type { SourceControlActionRecipe } from './source-control-ai-actions'
import { demoteActionArgumentChoices } from './source-control-action-argument-document'
import { readActionModelSelection } from './source-control-action-model-selection'
import type { CurrentActionSelection } from './source-control-action-selection'

export function pickSourceControlActionAgent(
  selection: CurrentActionSelection,
  agent: TuiAgent,
  observedAgent: TuiAgent | null,
  surface: SourceControlActionRecipe['surface'],
  codexProviderId?: string,
  codexProviderHostKey?: string
): CurrentActionSelection {
  const actual = isTuiAgent(selection.current.agentId) ? selection.current.agentId : observedAgent
  const sameProvider =
    selection.current.codexProviderId === codexProviderId &&
    (!codexProviderHostKey ||
      !selection.current.codexProviderHostKey ||
      selection.current.codexProviderHostKey === codexProviderHostKey)
  const same = actual === agent && sameProvider
  const preferences = selection.source.authoredPreferences
  const model = readActionModelSelection(preferences)
  const alreadyBound =
    sameProvider &&
    preferences?.agentId === agent &&
    (!model?.model || model.model.agentId === agent) &&
    Object.values(model?.options ?? {}).every((entry) => entry.agentId === agent)
  const document = selection.current.argumentChoices
  const {
    surface: _surface,
    codexProviderId: _oldProvider,
    codexProviderHostKey: _oldHost,
    ...current
  } = !same && document && (document.syntaxAgent !== agent || !sameProvider)
    ? demoteActionArgumentChoices(selection.current)
    : selection.current
  return {
    current: {
      ...current,
      agentId: agent,
      ...(agent === THIRD_PARTY_CODEX && codexProviderId
        ? {
            codexProviderId,
            codexProviderHostKey: codexProviderHostKey ?? selection.current.codexProviderHostKey
          }
        : {}),
      ...(surface ? { surface } : {})
    },
    source: same
      ? selection.source
      : {
          ...selection.source,
          authoredAgentId: agent,
          ...(selection.source.scope === 'repo' && !sameProvider
            ? { parentPreferences: undefined }
            : {}),
          authoredPreferences: alreadyBound ? preferences : undefined
        }
  }
}
