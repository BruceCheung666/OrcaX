import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import {
  assertWorkerProviderBinding,
  workerProviderError
} from '../../../../../orchestration/workers/launch/worker-codex-provider'
import type { OrcaRuntimeService } from '../../../../../orca-runtime'
import type { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import { getRemoteDispatch } from '../../../../../orchestration/db/remote-owned/remote-dispatch-records'
import { getRemoteRunLink } from '../../../../../orchestration/db/remote-owned/remote-run-links'
import {
  assertWorkerProviderHost,
  federatedWorkerProviderHost,
  type WorkerProviderHost
} from '../../../../../orchestration/workers/launch/worker-provider-host'
import { remoteServerName } from '../../../../../orchestration/federation/remote-owned/remote-owned-reads'
import type { AgentWorkersPart } from '../../../../../orchestration/workers/agent-workers-part'
import {
  parseRetriedWorkerLaunchOptions,
  type RecordedWorkerLaunchOptions
} from './launch/recorded-worker-launch-options'
import {
  retryRemoteHostMismatchError,
  retryWorkspaceGoneError
} from './worker-start-selector-refusal'
export {
  prepareRemoteOwnedRetryLaunch,
  callRemoteStartWithRetryLaunchFallback,
  withRemoteStartWarning
} from './worker-retry-remote-launch'

type RetryServerRuntime = Partial<Pick<OrcaRuntimeService, 'resolveOrchestrationWorkerServer'>>
type AgentLaunchers = Pick<AgentWorkersPart, 'resolveOrchestrationAgentLauncher'>

/** Rehydrates `--worktree`, `--agent`, `--model`, and `--effort` from a retried Dispatch when `--terminal` is absent. */
export async function withRetryWorkerLaunchDefaults<
  T extends {
    on?: string
    worktree?: string
    retryOf?: string
    terminal?: string
    agent?: string
    codexProviderId?: string
    model?: string
    effort?: string
    inheritedLaunchPreferences?: boolean
    inheritedWorktree?: boolean
  }
>(
  runtime: RetryServerRuntime & { parts: { workers: AgentLaunchers } },
  db: OrchestrationDb,
  taskId: string | undefined,
  params: T
): Promise<
  T & {
    inheritedLaunchPreferences?: boolean
    inheritedWorktree?: boolean
    retryProviderHost?: WorkerProviderHost
  }
> {
  if (!params.retryOf) {
    return params
  }
  const priorContext = db.dispatches.getDispatchContextById(params.retryOf)
  if (!priorContext) {
    const remotePrior = getRemoteDispatch(db, params.retryOf)
    if (!remotePrior || (taskId !== undefined && remotePrior.task_id !== taskId)) {
      return params
    }
    const agent = params.agent ?? remotePrior.agent ?? undefined
    const provider = retryWorkerProvider(params, remotePrior.agent, remotePrior.codex_provider_id)
    const link =
      provider || (!params.terminal && params.worktree === undefined)
        ? getRemoteRunLink(db, remotePrior.conversation_id)
        : undefined
    if (provider) {
      const target = params.on
        ? await runtime.resolveOrchestrationWorkerServer?.(params.on)
        : undefined
      provider.retryProviderHost = assertWorkerProviderHost(link, target)
    }
    if (params.terminal) {
      return params
    }
    const inherited =
      params.worktree === undefined
        ? await inheritRemoteRetryWorktree(runtime, params.retryOf, params.on, {
            environmentId: remotePrior.environment_id,
            worktreeId: remotePrior.worktree_id,
            recordedName: link?.server_name,
            peerResolvesMissing: true
          })
        : {}
    if (!provider && agent === params.agent && inherited.worktree === undefined) {
      return params
    }
    return { ...params, ...(agent !== undefined ? { agent } : {}), ...provider, ...inherited }
  }
  if (taskId !== undefined && priorContext.task_id !== taskId) {
    return params
  }
  const priorWorker = db.workerDispatches.getWorkerDispatch(params.retryOf)
  if (!priorWorker) {
    if (params.agent === THIRD_PARTY_CODEX || params.codexProviderId !== undefined) {
      throw workerProviderError('mismatch')
    }
    if (!params.terminal && params.worktree === undefined && !params.on) {
      throw retryWorkspaceGoneError(params.retryOf)
    }
    return params
  }
  const prior = parseRetriedWorkerLaunchOptions(priorWorker.start_options, priorContext)
  const provider = retryWorkerProvider(params, prior.agent, prior.codexProviderId)
  if (params.terminal) {
    return params
  }
  const federatedPrior = db.federatedDispatches.getFederatedDispatch(params.retryOf)
  if (provider && (federatedPrior || params.on)) {
    const target = params.on
      ? await runtime.resolveOrchestrationWorkerServer?.(params.on)
      : undefined
    provider.retryProviderHost = assertWorkerProviderHost(
      federatedWorkerProviderHost(federatedPrior, priorWorker.start_options),
      target
    )
  }
  let inherited: { worktree?: string; inheritedWorktree?: true } = {}
  if (params.worktree === undefined) {
    if (federatedPrior) {
      inherited = await inheritRemoteRetryWorktree(runtime, params.retryOf, params.on, {
        environmentId: federatedPrior.environment_id,
        worktreeId: federatedPrior.remote_worktree_id ?? priorWorker.worktree_id,
        recordedName: federatedPrior.environment_name
      })
    } else if (!params.on) {
      const priorWorktreeId = priorWorker.worktree_id ?? prior.resolvedWorktreeId
      if (!priorWorktreeId) {
        throw retryWorkspaceGoneError(params.retryOf)
      }
      inherited = { worktree: `id:${priorWorktreeId}`, inheritedWorktree: true }
    }
  }
  const agent = params.agent ?? prior.agent
  const sameAgent = matchesRetriedAgent(runtime.parts.workers, Boolean(params.on), agent, prior)
  const callerSpecifiedPreferences = params.model !== undefined || params.effort !== undefined
  const { model, effort } = prior
  const inheritPreferences = !callerSpecifiedPreferences && sameAgent && Boolean(model || effort)
  if (
    !provider &&
    agent === params.agent &&
    !inheritPreferences &&
    inherited.worktree === undefined
  ) {
    return params
  }
  return {
    ...params,
    ...inherited,
    ...provider,
    ...(agent !== undefined ? { agent } : {}),
    ...(inheritPreferences ? { model, effort, inheritedLaunchPreferences: true } : {})
  }
}

function retryWorkerProvider(
  params: { terminal?: string; agent?: string; codexProviderId?: string },
  agent?: string | null,
  id?: string | null
): { codexProviderId: string; retryProviderHost?: WorkerProviderHost } | undefined {
  if (
    agent !== THIRD_PARTY_CODEX &&
    !id &&
    params.agent !== THIRD_PARTY_CODEX &&
    !params.codexProviderId
  ) {
    return undefined
  }
  assertWorkerProviderBinding(agent, id ?? undefined)
  if (
    !id ||
    params.terminal ||
    (params.agent !== undefined && params.agent !== agent) ||
    (params.codexProviderId !== undefined && params.codexProviderId !== id)
  ) {
    throw workerProviderError('mismatch')
  }
  return { codexProviderId: id }
}

function matchesRetriedAgent(
  launchers: AgentLaunchers,
  remoteServer: boolean,
  effectiveAgent: string | undefined,
  prior: RecordedWorkerLaunchOptions
): boolean {
  if (!effectiveAgent || !prior.agent) {
    return false
  }
  if (
    effectiveAgent === prior.agent ||
    (prior.requestedAgent !== undefined && effectiveAgent === prior.requestedAgent)
  ) {
    return true
  }
  if (remoteServer) {
    return false
  }
  const resolvedEffective = resolveLauncher(launchers, effectiveAgent)
  const resolvedPrior =
    resolveLauncher(launchers, prior.agent) ??
    (prior.requestedAgent ? resolveLauncher(launchers, prior.requestedAgent) : undefined)
  return resolvedEffective !== undefined && resolvedEffective === resolvedPrior
}

async function inheritRemoteRetryWorktree(
  runtime: RetryServerRuntime,
  retryOf: string,
  on: string | undefined,
  prior: {
    environmentId: string
    worktreeId: string | null
    recordedName?: string | null
    peerResolvesMissing?: boolean
  }
): Promise<{ worktree?: string; inheritedWorktree?: true }> {
  if (!on) {
    const serverName = hasServerResolver(runtime)
      ? await remoteServerName(runtime, prior.environmentId, prior.recordedName)
      : (prior.recordedName ?? prior.environmentId)
    throw retryRemoteHostMismatchError(retryOf, serverName)
  }
  const targetServer = await runtime.resolveOrchestrationWorkerServer?.(on)
  if (targetServer?.environmentId !== prior.environmentId) {
    return {}
  }
  if (!prior.worktreeId) {
    if (prior.peerResolvesMissing) {
      return {}
    }
    throw retryWorkspaceGoneError(retryOf)
  }
  return { worktree: `id:${prior.worktreeId}`, inheritedWorktree: true }
}

function hasServerResolver(
  runtime: RetryServerRuntime
): runtime is Pick<OrcaRuntimeService, 'resolveOrchestrationWorkerServer'> {
  return typeof runtime.resolveOrchestrationWorkerServer === 'function'
}

function resolveLauncher(launchers: AgentLaunchers, selector: string): string | undefined {
  if (isTuiAgent(selector)) {
    return selector
  }
  try {
    return launchers.resolveOrchestrationAgentLauncher(selector)
  } catch {
    return undefined
  }
}
