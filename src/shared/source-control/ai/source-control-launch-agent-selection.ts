import { THIRD_PARTY_CODEX } from '../../agent-launch/catalog/agent-destination'
import { codexTextProvider } from './generation/codex-provider-text-models'
import {
  getRepoCommitMessageModelDiscoveryHostKey,
  LOCAL_COMMIT_MESSAGE_HOST_KEY
} from './generation/commit-message-host-key'
import { isCustomAgentId } from './generation/commit-message-agent-spec'
import { normalizeRepoSourceControlAiOverrides } from './settings/source-control-ai-repo-settings'
import { resolveSourceControlActionRecipe } from './source-control-ai-operation-policy'
import type {
  SourceControlActionId,
  SourceControlActionRecipe
} from './recipes/source-control-ai-actions'
import {
  filterEnabledTuiAgents,
  TUI_AGENT_AUTO_PICK_ORDER
} from '../../agent-launch/catalog/tui-agent-selection'
import type { GlobalSettings } from '../../settings/global-settings-types'
import type { Repo } from '../../repository/repo-types'
import type { TuiAgent } from '../../agent-launch/catalog/tui-agent'

export function readSourceControlLaunchRecipeAgentId(
  recipe: Pick<SourceControlActionRecipe, 'agentId'> | null | undefined
): TuiAgent | null {
  const agentId = recipe?.agentId
  return agentId && !isCustomAgentId(agentId) ? agentId : null
}

export function bindSourceControlLaunchRecipe<T extends SourceControlActionRecipe>(
  recipe: T,
  agent: TuiAgent,
  settings: Parameters<typeof codexTextProvider>[0] | null | undefined,
  executionHostId?: string | null,
  selectedId?: string
): T | null {
  if (agent !== THIRD_PARTY_CODEX) {
    return recipe.agentId === THIRD_PARTY_CODEX || selectedId !== undefined ? null : recipe
  }
  const pinned = recipe.agentId === THIRD_PARTY_CODEX
  const hostKey = getRepoCommitMessageModelDiscoveryHostKey({ executionHostId })
  if (
    !settings ||
    (pinned &&
      (!recipe.codexProviderId ||
        (selectedId !== undefined && selectedId !== recipe.codexProviderId) ||
        (recipe.codexProviderHostKey !== undefined && recipe.codexProviderHostKey !== hostKey)))
  ) {
    return null
  }
  const provider = codexTextProvider(settings, pinned ? recipe.codexProviderId : selectedId)
  return provider
    ? { ...recipe, agentId: agent, codexProviderId: provider.id, codexProviderHostKey: hostKey }
    : null
}

export function pickSourceControlLaunchAgent(args: {
  savedAgent?: TuiAgent | null
  defaultAgent: TuiAgent | 'blank' | null | undefined
  detectedAgents: TuiAgent[]
  disabledAgents?: TuiAgent[]
  chosenOpensAsChat?: (agent: TuiAgent) => boolean
}): TuiAgent | null {
  const enabledAgents = filterEnabledTuiAgents(args.detectedAgents, args.disabledAgents)
  const usable = (agent: TuiAgent): boolean =>
    enabledAgents.includes(agent) ||
    (filterEnabledTuiAgents([agent], args.disabledAgents).length > 0 &&
      args.chosenOpensAsChat?.(agent) === true)
  if (args.savedAgent && usable(args.savedAgent)) {
    return args.savedAgent
  }
  if (args.savedAgent === THIRD_PARTY_CODEX) {
    return null
  }
  if (args.defaultAgent && args.defaultAgent !== 'blank' && usable(args.defaultAgent)) {
    return args.defaultAgent
  }
  if (args.defaultAgent === THIRD_PARTY_CODEX) {
    return null
  }
  return (
    TUI_AGENT_AUTO_PICK_ORDER.find(
      (agent) => agent !== THIRD_PARTY_CODEX && enabledAgents.includes(agent)
    ) ?? null
  )
}

export type SourceControlLaunchAgentScope = {
  /** Agent the button would launch, after applying any repo override. */
  effectiveAgentId: TuiAgent | null
  effectiveCodexProviderId?: string
  globalCodexProviderId?: string
  /** Agent the button would launch without a repo override (global recipe or default). */
  globalAgentId: TuiAgent | null
  /** Repo silently pins a different agent than the global launch would use; surface before launching. */
  overridesGlobalAgent: boolean
}

export function resolveSourceControlLaunchAgentScope(input: {
  settings:
    | Partial<
        Pick<
          GlobalSettings,
          'sourceControlAi' | 'commitMessageAi' | 'defaultTuiAgent' | 'defaultCodexProviderId'
        >
      >
    | null
    | undefined
  repo?: Pick<Repo, 'sourceControlAi'> | null
  actionId: SourceControlActionId
  hostKey?: string
}): SourceControlLaunchAgentScope {
  const effectiveRecipe = resolveSourceControlActionRecipe({
    settings: input.settings,
    repo: input.repo,
    actionId: input.actionId
  })
  const effectiveAgentId = readSourceControlLaunchRecipeAgentId(effectiveRecipe)
  const globalRecipe = resolveSourceControlActionRecipe({
    settings: input.settings,
    repo: null,
    actionId: input.actionId
  })
  const globalRecipeAgentId = readSourceControlLaunchRecipeAgentId(globalRecipe)
  // Compare against the actual no-override launch, including default-agent fallback when no global recipe names one.
  const defaultTuiAgent = input.settings?.defaultTuiAgent
  const globalAgentId =
    globalRecipeAgentId ?? (defaultTuiAgent && defaultTuiAgent !== 'blank' ? defaultTuiAgent : null)
  const globalOnHost =
    !globalRecipe.codexProviderHostKey ||
    globalRecipe.codexProviderHostKey === (input.hostKey ?? LOCAL_COMMIT_MESSAGE_HOST_KEY)
  const globalProviderId = globalRecipeAgentId
    ? globalRecipe.codexProviderId
    : globalAgentId === THIRD_PARTY_CODEX
      ? input.settings?.defaultCodexProviderId
      : undefined
  const hasRepoAgentOverride =
    normalizeRepoSourceControlAiOverrides(input.repo?.sourceControlAi)?.actionOverrides?.[
      input.actionId
    ]?.agentId !== undefined
  return {
    effectiveAgentId,
    globalAgentId,
    ...(effectiveRecipe.codexProviderId
      ? { effectiveCodexProviderId: effectiveRecipe.codexProviderId }
      : {}),
    ...(globalOnHost && globalProviderId ? { globalCodexProviderId: globalProviderId } : {}),
    overridesGlobalAgent:
      hasRepoAgentOverride &&
      effectiveAgentId !== null &&
      (!globalOnHost ||
        effectiveAgentId !== globalAgentId ||
        effectiveRecipe.codexProviderId !== globalProviderId)
  }
}

export type SourceControlActionRecipeOverrideField =
  | 'agent'
  | 'commandTemplate'
  | 'agentArgs'
  | 'launchPreferences'
  | 'surface'

export type SourceControlActionRecipeOverride = {
  repoId: string
  repoName: string
  fields: SourceControlActionRecipeOverrideField[]
}

export type SourceControlActionRecipeOverrideSummary = {
  count: number
  overrides: SourceControlActionRecipeOverride[]
}

type NormalizedRepoSourceControlAiOverrides = NonNullable<
  ReturnType<typeof normalizeRepoSourceControlAiOverrides>
>

function hasActionOverride(
  overrides: NormalizedRepoSourceControlAiOverrides['actionOverrides'] | undefined,
  actionId: SourceControlActionId
): boolean {
  return Object.hasOwn(overrides ?? {}, actionId)
}

function readRecipeOverrideFields(
  recipe:
    | NonNullable<NormalizedRepoSourceControlAiOverrides['actionOverrides']>[SourceControlActionId]
    | null
    | undefined
): SourceControlActionRecipeOverrideField[] {
  const fields: SourceControlActionRecipeOverrideField[] = []
  if (Object.hasOwn(recipe ?? {}, 'agentId')) {
    fields.push('agent')
  }
  if (Object.hasOwn(recipe ?? {}, 'commandInputTemplate')) {
    fields.push('commandTemplate')
  }
  if (Object.hasOwn(recipe ?? {}, 'agentArgs')) {
    fields.push('agentArgs')
  }
  if (Object.hasOwn(recipe ?? {}, 'launchPreferences')) {
    fields.push('launchPreferences')
  }
  if (Object.hasOwn(recipe ?? {}, 'surface')) {
    fields.push('surface')
  }
  return fields
}

/** Warn global editors about repos whose own recipes will retain their settings. */
export function summarizeReposOverridingActionRecipe(input: {
  repos: readonly Pick<Repo, 'id' | 'displayName' | 'sourceControlAi'>[]
  actionId: SourceControlActionId
}): SourceControlActionRecipeOverrideSummary {
  const overrides: SourceControlActionRecipeOverride[] = []
  for (const repo of input.repos) {
    const actionOverrides = normalizeRepoSourceControlAiOverrides(
      repo.sourceControlAi
    )?.actionOverrides
    if (!hasActionOverride(actionOverrides, input.actionId)) {
      continue
    }
    overrides.push({
      repoId: repo.id,
      repoName: repo.displayName,
      fields: readRecipeOverrideFields(actionOverrides?.[input.actionId])
    })
  }
  return { count: overrides.length, overrides }
}
