import {
  getRepoCommitMessageModelDiscoveryHostKey,
  LOCAL_COMMIT_MESSAGE_HOST_KEY
} from './generation/commit-message-host-key'
import { THIRD_PARTY_CODEX } from '../../agent-launch/catalog/agent-destination'
import { trimActionArgumentDocument } from './recipes/source-control-action-argument-document'
import {
  selectSourceControlActionRecipe,
  type CurrentActionSelection,
  type SelectedSourceControlActionRecipe
} from './recipes/source-control-action-selection'
import type { GlobalSettings } from '../../settings/global-settings-types'
import type { Repo } from '../../repository/repo-types'
import {
  readSourceControlActionDefault,
  sourceControlCodexBinding,
  resolveSourceControlActionCommandTemplate,
  type AiActionId,
  type SourceControlActionRecipe,
  type SourceControlTextActionId,
  isGlobalAiTextAction
} from './recipes/source-control-ai-actions'
import { commandTemplateFromOperationInstruction } from './recipes/source-control-ai-command-template'
import { normalizeRepoSourceControlAiOverrides } from './settings/source-control-ai-repo-settings'
import {
  DEFAULT_SOURCE_CONTROL_AI_PR_CREATION_DEFAULTS,
  normalizeSourceControlAiSettings
} from './settings/source-control-ai-settings'
import type {
  RepoSourceControlAiOverrides,
  AiTextOperation,
  SourceControlAiPrCreationDefaults,
  SourceControlAiSettings
} from './settings/source-control-ai-settings-types'
import type { CustomAgentId } from './generation/commit-message-agent-spec'
import type { TuiAgent } from '../../agent-launch/catalog/tui-agent'

function readRepoInstructionOverride(
  instructions: RepoSourceControlAiOverrides['instructionsByOperation'],
  operation: SourceControlTextActionId
): string | undefined {
  if (!Object.hasOwn(instructions ?? {}, operation)) {
    return undefined
  }
  const instruction = instructions?.[operation]
  return typeof instruction === 'string' ? instruction : undefined
}

export function resolveInstructionsFromNormalized(
  source: SourceControlAiSettings,
  repoOverrides: RepoSourceControlAiOverrides | null | undefined,
  operation: AiTextOperation,
  legacyCustomPrompt: string | undefined
): string {
  const repoInstruction = isGlobalAiTextAction(operation)
    ? undefined
    : readRepoInstructionOverride(repoOverrides?.instructionsByOperation, operation)
  if (repoInstruction !== undefined) {
    return repoInstruction.trim()
  }
  const globalInstruction = source.instructionsByOperation[operation]
  if (typeof globalInstruction === 'string') {
    return globalInstruction.trim()
  }
  return operation === 'commitMessage' ? (legacyCustomPrompt ?? '').trim() : ''
}

export function resolveSourceControlAiInstructions(args: {
  settings: Pick<GlobalSettings, 'sourceControlAi' | 'commitMessageAi'>
  repo?: Pick<Repo, 'sourceControlAi'> | null
  operation: AiTextOperation
}): string {
  const source = normalizeSourceControlAiSettings(
    args.settings.sourceControlAi,
    args.settings.commitMessageAi
  )
  return resolveInstructionsFromNormalized(
    source,
    normalizeRepoSourceControlAiOverrides(args.repo?.sourceControlAi),
    args.operation,
    args.settings.commitMessageAi?.customPrompt
  )
}

export function hasConfiguredSourceControlAiInstructions(args: {
  settings: Pick<GlobalSettings, 'sourceControlAi' | 'commitMessageAi'>
  repo?: Pick<Repo, 'sourceControlAi'> | null
  operation: AiTextOperation
}): boolean {
  const repoInstruction = isGlobalAiTextAction(args.operation)
    ? undefined
    : readRepoInstructionOverride(
        normalizeRepoSourceControlAiOverrides(args.repo?.sourceControlAi)?.instructionsByOperation,
        args.operation
      )
  return repoInstruction !== undefined || resolveSourceControlAiInstructions(args).length > 0
}

export function resolvePrCreationDefaults(
  source: SourceControlAiSettings,
  repoOverrides: RepoSourceControlAiOverrides | null | undefined,
  productDefaults: SourceControlAiPrCreationDefaults | undefined
): Required<SourceControlAiPrCreationDefaults> {
  const base = {
    ...DEFAULT_SOURCE_CONTROL_AI_PR_CREATION_DEFAULTS,
    ...productDefaults,
    ...source.prCreationDefaults
  }
  const repoDefaults = repoOverrides?.prCreationDefaults
  return repoDefaults
    ? {
        draft: repoDefaults.draft ?? base.draft,
        useTemplate: repoDefaults.useTemplate ?? base.useTemplate,
        generateDetailsOnOpen: repoDefaults.generateDetailsOnOpen ?? base.generateDetailsOnOpen,
        openAfterCreate: repoDefaults.openAfterCreate ?? base.openAfterCreate
      }
    : base
}

// An agent override can inherit a provider's command and launch choices only on that same host and provider.
function inheritsAgentSetup(
  global: Pick<SourceControlActionRecipe, 'agentId' | 'codexProviderId' | 'codexProviderHostKey'>,
  repo: Pick<SourceControlActionRecipe, 'agentId' | 'codexProviderId'> | undefined,
  hostKey: string
) {
  if (
    repo?.agentId === undefined ||
    (repo.agentId !== THIRD_PARTY_CODEX && global.agentId !== THIRD_PARTY_CODEX)
  ) {
    return true
  }
  return (
    global.agentId === repo.agentId &&
    !!global.codexProviderId &&
    global.codexProviderId === repo.codexProviderId &&
    (global.codexProviderHostKey ?? LOCAL_COMMIT_MESSAGE_HOST_KEY) === hostKey
  )
}

export function resolveActionRecipeForTextOperation(
  source: SourceControlAiSettings,
  repoOverrides: RepoSourceControlAiOverrides | null | undefined,
  operation: AiTextOperation,
  hostKey = LOCAL_COMMIT_MESSAGE_HOST_KEY
): {
  agentId?: TuiAgent | CustomAgentId | null
  codexProviderId?: string
  codexProviderHostKey?: string
  commandInputTemplate: string
  agentArgs?: string
} {
  const globalRecipe = readSourceControlActionDefault(source.actions, operation)
  const repoRecipe = isGlobalAiTextAction(operation)
    ? undefined
    : repoOverrides?.actionOverrides?.[operation]
  const repoInstruction = isGlobalAiTextAction(operation)
    ? undefined
    : readRepoInstructionOverride(repoOverrides?.instructionsByOperation, operation)
  const fallbackTemplate =
    repoInstruction !== undefined
      ? commandTemplateFromOperationInstruction(operation, repoInstruction)
      : resolveSourceControlActionCommandTemplate(source.actions, operation)
  const repoTemplate =
    typeof repoRecipe?.commandInputTemplate === 'string'
      ? repoRecipe.commandInputTemplate.trim()
      : undefined
  const repoAgentArgs =
    typeof repoRecipe?.agentArgs === 'string'
      ? repoRecipe.agentArgs.trim()
      : repoRecipe?.agentArgs === null
        ? ''
        : undefined
  return {
    ...sourceControlCodexBinding(repoRecipe?.agentId !== undefined ? repoRecipe : globalRecipe),
    ...(repoRecipe?.agentId !== undefined
      ? { agentId: repoRecipe.agentId }
      : globalRecipe.agentId !== undefined
        ? { agentId: globalRecipe.agentId }
        : {}),
    ...(repoAgentArgs !== undefined
      ? { agentArgs: repoAgentArgs }
      : globalRecipe.agentArgs !== undefined &&
          inheritsAgentSetup(globalRecipe, repoRecipe, hostKey)
        ? { agentArgs: globalRecipe.agentArgs }
        : {}),
    commandInputTemplate:
      repoTemplate !== undefined
        ? repoTemplate
        : globalRecipe.commandInputTemplate !== undefined
          ? globalRecipe.commandInputTemplate
          : fallbackTemplate
  }
}

export function resolveSourceControlAiPrCreationDefaults(input: {
  settings: Pick<GlobalSettings, 'commitMessageAi' | 'sourceControlAi'>
  repo?: Pick<Repo, 'sourceControlAi'> | null
  prCreationProductDefaults?: SourceControlAiPrCreationDefaults
}): Required<SourceControlAiPrCreationDefaults> {
  const source = normalizeSourceControlAiSettings(
    input.settings.sourceControlAi,
    input.settings.commitMessageAi
  )
  return resolvePrCreationDefaults(
    source,
    normalizeRepoSourceControlAiOverrides(input.repo?.sourceControlAi),
    input.prCreationProductDefaults
  )
}

export function resolveSourceControlAiEnabled(input: {
  settings: Pick<GlobalSettings, 'sourceControlAi' | 'commitMessageAi'> | null | undefined
  repo?: Pick<Repo, 'sourceControlAi'> | null
}): boolean {
  const source = normalizeSourceControlAiSettings(
    input.settings?.sourceControlAi,
    input.settings?.commitMessageAi
  )
  return (
    normalizeRepoSourceControlAiOverrides(input.repo?.sourceControlAi)?.enabled ?? source.enabled
  )
}

export function captureSourceControlActionSelection(input: {
  settings: Pick<GlobalSettings, 'sourceControlAi' | 'commitMessageAi'> | null | undefined
  repo?: Pick<Repo, 'sourceControlAi' | 'connectionId' | 'executionHostId'> | null
  actionId: AiActionId
}): CurrentActionSelection {
  const source = normalizeSourceControlAiSettings(
    input.settings?.sourceControlAi,
    input.settings?.commitMessageAi
  )
  const globalRecipe = readSourceControlActionDefault(source.actions, input.actionId)
  const repoRecipe = isGlobalAiTextAction(input.actionId)
    ? undefined
    : normalizeRepoSourceControlAiOverrides(input.repo?.sourceControlAi)?.actionOverrides?.[
        input.actionId
      ]
  const commandInputTemplate = resolveSourceControlActionCommandTemplate(
    source.actions,
    input.actionId
  )
  const ownsRaw = repoRecipe?.agentArgs !== undefined
  const inherit = inheritsAgentSetup(
    globalRecipe,
    repoRecipe,
    getRepoCommitMessageModelDiscoveryHostKey(input.repo ?? {})
  )
  const raw = ownsRaw ? repoRecipe : inherit ? globalRecipe : undefined
  const {
    launchPreferences: _globalPreferences,
    argumentChoices: _globalDocument,
    agentArgs: _globalArgs,
    surface: globalSurface,
    codexProviderId: _globalProvider,
    codexProviderHostKey: _globalProviderHost,
    ...globalBase
  } = globalRecipe
  const current = trimActionArgumentDocument({
    ...globalBase,
    ...sourceControlCodexBinding(
      repoRecipe?.agentId !== undefined
        ? repoRecipe
        : {
            ...globalRecipe,
            codexProviderHostKey: globalRecipe.codexProviderHostKey ?? LOCAL_COMMIT_MESSAGE_HOST_KEY
          }
    ),
    commandInputTemplate,
    ...(raw?.agentArgs !== undefined ? { agentArgs: raw.agentArgs ?? '' } : {}),
    ...(raw?.argumentChoices ? { argumentChoices: raw.argumentChoices } : {}),
    ...((repoRecipe?.surface ?? (repoRecipe?.agentId === undefined ? globalSurface : undefined))
      ? { surface: repoRecipe?.surface ?? globalSurface }
      : {}),
    ...(repoRecipe?.agentId !== undefined ? { agentId: repoRecipe.agentId } : {}),
    ...(typeof repoRecipe?.commandInputTemplate === 'string'
      ? { commandInputTemplate: repoRecipe.commandInputTemplate.trim() }
      : {})
  })
  return {
    current,
    source: repoRecipe
      ? {
          scope: 'repo',
          authoredAgentId: repoRecipe.agentId,
          authoredPreferences: repoRecipe.launchPreferences,
          parentPreferences: inherit ? globalRecipe.launchPreferences : undefined,
          ownsArgs: ownsRaw
        }
      : {
          scope: 'global',
          authoredAgentId: globalRecipe.agentId,
          authoredPreferences: globalRecipe.launchPreferences
        }
  }
}

export function resolveSourceControlActionRecipe(
  input: Parameters<typeof captureSourceControlActionSelection>[0]
): SelectedSourceControlActionRecipe {
  return selectSourceControlActionRecipe(captureSourceControlActionSelection(input))
}
