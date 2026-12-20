import { useMemo, useCallback } from 'react'
import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import { getRepoCommitMessageModelDiscoveryHostKey } from '../../../../../shared/source-control/ai/generation/commit-message-host-key'
import { shallow } from '@/store/shallow'
import { acceptAgentPickerArguments } from '../../../../../shared/agent-launch/picker/agent-launch-picker-edits'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import {
  canonicalSourceControlActionSelection,
  type SelectedSourceControlActionRecipe,
  selectSourceControlActionRecipe,
  pickSourceControlActionAgent,
  type CurrentActionSelection
} from '../../../../../shared/source-control/ai/recipes/source-control-action-selection'
import {
  sourceControlActionExecutionArgs,
  selectedSourceControlActionPreferences
} from '../../../../../shared/source-control/ai/recipes/source-control-action-launch-preferences'

export function useSourceControlPickerDraft(
  launchSelection: CurrentActionSelection | undefined,
  recipe: SelectedSourceControlActionRecipe,
  selectedAgent: AgentPickerEntry['agent'] | null,
  surface: AgentPickerEntry['defaultSurface'] | undefined | null
) {
  const selectedSetup = launchSelection ?? canonicalSourceControlActionSelection(recipe)
  const {
    agentId,
    codexProviderId,
    codexProviderHostKey,
    agentArgs: sourceArgs,
    argumentChoices,
    surface: sourceSurface
  } = selectedSetup.current
  const source = selectedSetup.source
  const setupSelection = useMemo(
    () => ({
      current: {
        agentId,
        codexProviderId,
        codexProviderHostKey,
        agentArgs: sourceArgs,
        argumentChoices,
        surface: sourceSurface
      },
      source
    }),
    [
      agentId,
      codexProviderId,
      codexProviderHostKey,
      sourceArgs,
      argumentChoices,
      sourceSurface,
      source
    ]
  )
  return useCallback(
    (entry: AgentPickerEntry) =>
      sourceControlPickerDraft(
        setupSelection,
        entry,
        (selectedAgent === entry.agent ? surface : undefined) ?? entry.defaultSurface,
        selectedAgent
      ),
    [setupSelection, surface, selectedAgent]
  )
}

export function sourceControlPickerHostKey(entry: AgentPickerEntry | undefined) {
  return getRepoCommitMessageModelDiscoveryHostKey({
    executionHostId: entry?.rows[0]?.executionHostId
  })
}

export function sourceControlPickerDraft(
  selection: CurrentActionSelection,
  entry: AgentPickerEntry,
  surface = entry.defaultSurface,
  observedAgent: AgentPickerEntry['agent'] | null = entry.agent
): AgentPickerDraft {
  const current = selection.current
  const host = sourceControlPickerHostKey(entry)
  const codexProviderId =
    entry.agent !== THIRD_PARTY_CODEX
      ? undefined
      : current.agentId === THIRD_PARTY_CODEX
        ? current.codexProviderHostKey && current.codexProviderHostKey !== host
          ? ''
          : (current.codexProviderId ?? '')
        : entry.codexProviderId
  const bound = pickSourceControlActionAgent(
    selection,
    entry.agent,
    observedAgent,
    surface,
    codexProviderId,
    host
  )
  const recipe = selectSourceControlActionRecipe(bound)
  const preferences = selectedSourceControlActionPreferences(recipe, entry.agent)
  const modelSelection = recipe.resolvedChoiceSources.model
  const delegated = [
    ...(modelSelection?.model?.agentId === entry.agent && modelSelection.model.value === null
      ? ['model']
      : []),
    ...Object.entries(modelSelection?.options ?? {}).flatMap(([key, value]) =>
      value.agentId === entry.agent && value.value === null ? [key] : []
    )
  ]
  const argumentsText = sourceControlActionExecutionArgs(recipe, entry.agent)
  return {
    agent: entry.agent,
    ...(codexProviderId !== undefined ? { codexProviderId } : {}),
    surface,
    delegated,
    choices: {
      ...(preferences?.model ? { model: preferences.model } : {}),
      ...(preferences?.options ? { options: preferences.options } : {}),
      ...(preferences?.permissionMode ? { permissionMode: preferences.permissionMode } : {})
    },
    arguments: argumentsText,
    recipeEdits: { selection: bound, changed: false, argumentsAuthored: false },
    ...(argumentsText !== undefined ? { argumentsOwner: entry.ownerKey } : {})
  }
}

/** Save only authored deltas; inherited choices remain owned by their existing recipe scope. */
export function applySourceControlPickerDraft(
  selection: CurrentActionSelection,
  entry: AgentPickerEntry,
  draft: AgentPickerDraft
): CurrentActionSelection {
  draft = acceptAgentPickerArguments(entry, draft)
  const receipt = draft.recipeEdits
  if (
    !receipt?.changed ||
    draft.agent !== entry.agent ||
    draft.codexProviderId !== selection.current.codexProviderId
  ) {
    return selection
  }
  return {
    current: {
      ...selection.current,
      agentArgs: receipt.selection.current.agentArgs,
      argumentChoices: receipt.selection.current.argumentChoices,
      agentId: selection.current.agentId,
      surface: selection.current.surface
    },
    source: {
      ...selection.source,
      authoredPreferences: receipt.selection.source.authoredPreferences,
      ...(selection.source.scope === 'repo' && receipt.selection.source.scope === 'repo'
        ? { ownsArgs: receipt.selection.source.ownsArgs }
        : {})
    }
  }
}

/** Template edits do not change the staged setup's source or ownership. */
export function sameSourceControlSetupSelection(
  a: CurrentActionSelection,
  b: CurrentActionSelection
) {
  const x = a.current.argumentChoices
  const y = b.current.argumentChoices
  return (
    a.current.agentId === b.current.agentId &&
    a.current.codexProviderId === b.current.codexProviderId &&
    a.current.codexProviderHostKey === b.current.codexProviderHostKey &&
    a.current.surface === b.current.surface &&
    a.current.agentArgs === b.current.agentArgs &&
    (x === y ||
      (!!x &&
        !!y &&
        x.syntaxAgent === y.syntaxAgent &&
        x.nodes.length === y.nodes.length &&
        x.nodes.every((node, i) => node.at === y.nodes[i].at && node.text === y.nodes[i].text))) &&
    a.source.scope === b.source.scope &&
    a.source.authoredAgentId === b.source.authoredAgentId &&
    samePreferences(a.source.authoredPreferences, b.source.authoredPreferences) &&
    (a.source.scope !== 'repo' ||
      (b.source.scope === 'repo' &&
        a.source.ownsArgs === b.source.ownsArgs &&
        samePreferences(a.source.parentPreferences, b.source.parentPreferences)))
  )
}

function samePreferences(
  a: CurrentActionSelection['source']['authoredPreferences'],
  b: CurrentActionSelection['source']['authoredPreferences']
) {
  const x = a?.modelSelection
  const y = b?.modelSelection
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.agentId === b.agentId &&
      a.model === b.model &&
      a.permissionMode === b.permissionMode &&
      shallow(a.options, b.options) &&
      (x === y ||
        (!!x &&
          !!y &&
          x.base === y.base &&
          shallow(x.model, y.model) &&
          Object.keys(x.options ?? {}).length === Object.keys(y.options ?? {}).length &&
          Object.entries(x.options ?? {}).every(([key, value]) =>
            shallow(value, y.options?.[key])
          ))))
  )
}
