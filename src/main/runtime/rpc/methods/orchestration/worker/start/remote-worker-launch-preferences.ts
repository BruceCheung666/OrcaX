import {
  ORCHESTRATION_CODEX_PROFILES_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY
} from '../../../../../../../shared/orchestration/orchestration-runtime-capabilities'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import { resolveFederatedWorkerLaunchPreferences } from './launch/worker-launch-preferences'

export async function prepareRemoteOwnedRetryLaunch<
  T extends {
    agent?: string
    codexProfile?: string
    inheritedCodexProfileId?: string
    requiresRemoteCodexProfile?: true
    model?: string
    effort?: string
    worktree?: string
    inheritedLaunchPreferences?: boolean
  }
>(
  params: T,
  serverName: string,
  supports: (capability: string) => Promise<boolean>
): Promise<{ params: T; warning?: string }> {
  if (
    params.inheritedCodexProfileId ||
    ((params.codexProfile || params.requiresRemoteCodexProfile) &&
      !(await supports(ORCHESTRATION_CODEX_PROFILES_RUNTIME_CAPABILITY)))
  ) {
    throw new OrchestrationError(
      'capability_unsupported',
      'This worker server does not support the selected Codex profile.',
      { effectsApplied: false }
    )
  }
  // Only the execution host knows the named profile's default model and allowed choices.
  if (
    params.codexProfile ||
    params.requiresRemoteCodexProfile ||
    (!params.model && !params.effort)
  ) {
    return { params }
  }
  const capabilities = (await supports(ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY))
    ? [ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY]
    : []
  const createsWorktree = params.worktree === 'new-top-level' || params.worktree === 'new-child'
  try {
    const plan = resolveFederatedWorkerLaunchPreferences({
      params,
      createsWorktree,
      capabilities,
      serverName
    })
    return {
      params: { ...params, model: plan.model, effort: plan.effort },
      ...(plan.warning ? { warning: plan.warning } : {})
    }
  } catch (error) {
    if (error instanceof OrchestrationError) {
      throw new OrchestrationError(error.code, error.message, { effectsApplied: false })
    }
    throw error
  }
}
