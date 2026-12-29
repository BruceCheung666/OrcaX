import type { RpcResultByMethod } from '../../../../../../shared/rpc-contract/rpc-result-by-method'
import { isRuntimeCompatBlockError } from '@/runtime/rpc/compatibility/runtime-protocol-compat'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { translate } from '@/i18n/i18n'
import {
  AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY,
  AGENT_LAUNCH_RUNTIME_CAPABILITY
} from '../../../../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import {
  workspacePlanCapabilities,
  WORKTREE_CREATE_AGENT_OPTIONS_RUNTIME_CAPABILITY,
  WORKTREE_CREATE_HOST_OWNED_SETTINGS_RUNTIME_CAPABILITY
} from '../../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import type { ClientWorktreeCreateSettings } from './client-worktree-create-settings'
import {
  buildRuntimeWorktreeCreateParams,
  type CreatedWorktreeResult,
  type HostAgentLaunch,
  type WorktreeCreateAttempt,
  type WorktreeCreateRequest
} from './worktree-create-payload'

/** Choose one planner for paired-host create: capable host settings or universally accepted desktop-built command. */
export async function createWorktreeOnRuntimeHost(
  environmentId: string,
  request: WorktreeCreateRequest,
  attempt: WorktreeCreateAttempt,
  clientCreateSettings: ClientWorktreeCreateSettings
): Promise<CreatedWorktreeResult> {
  if (request.options?.workspacePlan) {
    for (const capability of workspacePlanCapabilities(request.options.workspacePlan)) {
      if (!(await hostSupportsCapability(environmentId, capability))) {
        throw new Error('Update OrcaX on the workspace host to use these workspace options.')
      }
    }
  }
  // A host that owns these settings is edited from Settings; sending ours would override what the user set there.
  const hostOwnsCreateSettings = await hostSupportsCapability(
    environmentId,
    WORKTREE_CREATE_HOST_OWNED_SETTINGS_RUNTIME_CAPABILITY
  )
  const call = async (
    launch?: HostAgentLaunch,
    creationLaunch?: NonNullable<WorktreeCreateRequest['options']>['creationAgentLaunch']
  ): Promise<CreatedWorktreeResult> => ({
    ...(await callRuntimeRpc<RpcResultByMethod['worktree.create']>(
      { kind: 'environment', environmentId },
      'worktree.create',
      {
        ...buildRuntimeWorktreeCreateParams(request, attempt, launch, creationLaunch),
        // Why: an older host's own store defaults would otherwise override the user's choices.
        ...(hostOwnsCreateSettings ? {} : clientCreateSettings)
      },
      // Creating a workspace is the user's act: it may wake an idle-stopped WSL host (#46567).
      { timeoutMs: 10 * 60_000, wake: true }
    )),
    ...(hostOwnsCreateSettings ? { hostOwnsCreateSettings: true as const } : {})
  })
  const creationLaunch = request.options?.creationAgentLaunch
  const provider =
    creationLaunch?.codexProviderId ??
    request.options?.hostAgentLaunch?.codexProviderId ??
    request.startup?.codexProviderId
  if (
    provider &&
    !(await hostSupportsCapability(environmentId, AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY))
  ) {
    throw new Error(
      translate(
        'agentPicker.codexProviderHostUpdate',
        'Update OrcaX on the workspace host to use Third-party Codex.'
      )
    )
  }
  if (
    creationLaunch &&
    (await hostSupportsCapability(environmentId, WORKTREE_CREATE_AGENT_OPTIONS_RUNTIME_CAPABILITY))
  ) {
    try {
      return await call(undefined, creationLaunch)
    } catch (error) {
      if (provider || !isUnknownAgentRefusal(error)) {
        throw error
      }
    }
  }
  if (request.options?.legacyStartup) {
    const startup = request.options.legacyStartup()
    request = {
      ...request,
      startup,
      options: {
        ...request.options,
        startupDraft: startup ? undefined : request.options.startupDraft
      }
    }
  }
  const launch = request.options?.hostAgentLaunch
  if (!launch || !(await hostSupportsCapability(environmentId, AGENT_LAUNCH_RUNTIME_CAPABILITY))) {
    return call()
  }
  try {
    return { ...(await call(launch)), hostPlannedStartup: true }
  } catch (error) {
    if (provider || !isUnknownAgentRefusal(error)) {
      throw error
    }
    // Why: a host older than the agent refuses its name while validating, before creating anything.
    return call()
  }
}

/** A failed read-only probe keeps the older plan; a compat block still stops the create. */
async function hostSupportsCapability(environmentId: string, capability: string): Promise<boolean> {
  try {
    return await runtimeEnvironmentSupportsCapability(environmentId, capability)
  } catch (error) {
    if (isRuntimeCompatBlockError(error)) {
      throw error
    }
    return false
  }
}

function isUnknownAgentRefusal(error: unknown): boolean {
  return (
    error instanceof RuntimeRpcCallError &&
    error.code === 'invalid_argument' &&
    error.message === 'Unknown TUI agent'
  )
}
