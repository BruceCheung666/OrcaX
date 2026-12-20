import { toRuntimeExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { hasActionAgentRecipe } from '../../../../../shared/source-control/ai/recipes/source-control-ai-command-template'
import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import { AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY } from '../../../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import { normalizeSourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings'
import { resolveActionRecipeForTextOperation } from '../../../../../shared/source-control/ai/source-control-ai-operation-policy'
import { textGenerationCopyText } from '@/lib/text-generation/text-generation-error-copy'
import { runtimeEnvironmentSupportsCapability } from '../../rpc/compatibility/runtime-capability-proof'
import type {
  RuntimeGenerateCommitMessageOverrides,
  RuntimeGitContext
} from './runtime-git-client-context'

export async function resolveCodexTextRoute(
  context: RuntimeGitContext,
  operation: 'commitMessage' | 'pullRequest',
  overrides?: RuntimeGenerateCommitMessageOverrides
): Promise<{ prefs: RuntimeGitContext['prefs']; error: string | null }> {
  const { prefs, target } = context
  const unchanged = { prefs, error: null }
  if (target.kind !== 'environment') {
    return unchanged
  }
  const params = overrides?.sourceControlAiResolvedParams
  if (params) {
    return params.agentId === THIRD_PARTY_CODEX || params.codexProviderId !== undefined
      ? { prefs, error: await codexTextRouteError(context) }
      : unchanged
  }
  const source = normalizeSourceControlAiSettings(
    overrides?.sourceControlAi ?? prefs?.sourceControlAi,
    prefs?.commitMessageAi
  )
  const recipe = resolveActionRecipeForTextOperation(
    source,
    context.repo?.sourceControlAi,
    operation
  )
  const agent = hasActionAgentRecipe(recipe) ? recipe.agentId : source.agentId
  if (agent) {
    return agent === THIRD_PARTY_CODEX
      ? { prefs, error: await codexTextRouteError(context) }
      : unchanged
  }

  if (
    prefs?.defaultTuiAgent !== THIRD_PARTY_CODEX &&
    !(await runtimeEnvironmentSupportsCapability(
      target.environmentId,
      AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY
    ))
  ) {
    return unchanged
  }

  // A one-click action follows the execution host's default just like the generation dialog.
  const [{ ensureAgentLaunchPreferences }, { isInheritedAgentLaunchPreferences }, { useAppStore }] =
    await Promise.all([
      import('@/runtime/agent-launch-settings/use-host-agent-launch-preferences'),
      import('@/runtime/agent-launch-settings/host-agent-launch-preferences-resource'),
      import('@/store/index')
    ])
  const host = await ensureAgentLaunchPreferences(useAppStore.getState(), {
    kind: 'floating',
    executionHostId: toRuntimeExecutionHostId(target.environmentId)
  })
  const clientUsesProvider = prefs?.defaultTuiAgent === THIRD_PARTY_CODEX
  if (isInheritedAgentLaunchPreferences(host)) {
    return clientUsesProvider
      ? { prefs, error: textGenerationCopyText('codexProviderDirectLaunch') }
      : unchanged
  }
  if (host.defaultTuiAgent !== THIRD_PARTY_CODEX && !clientUsesProvider) {
    return unchanged
  }
  return {
    prefs: { ...prefs, defaultTuiAgent: host.defaultTuiAgent ?? null },
    error: await codexTextRouteError(context)
  }
}

export async function codexTextRouteError(context: RuntimeGitContext): Promise<string | null> {
  if (
    context.target.kind === 'environment' &&
    (!context.worktreeId ||
      !(await runtimeEnvironmentSupportsCapability(
        context.target.environmentId,
        AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY
      )))
  ) {
    return textGenerationCopyText('codexProviderDirectLaunch')
  }
  return null
}
