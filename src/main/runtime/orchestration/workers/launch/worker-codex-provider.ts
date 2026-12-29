import {
  CODEX_PROVIDER_EFFORTS,
  isCodexProviderId,
  isCodexProviderModel,
  resolveCodexProvider,
  type CodexProvidersSettings
} from '#shared/agent-accounts/codex/codex-providers'
import {
  resolveCodexProviderSelector,
  THIRD_PARTY_CODEX
} from '#shared/agent-launch/catalog/agent-destination'
import { AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY } from '#shared/agent-launch/contracts/agent-launch-runtime-capability'
import { ORCHESTRATION_CONTRACT_PREFLIGHT_TIMEOUT_MS } from '#shared/orchestration/orchestration-timing-budgets'
import {
  workerCodexMessages,
  WorkerCodexProvidersResult,
  type WorkerCodexProviders
} from '#shared/orchestration/workers/worker-codex-providers'
import type { AgentWorkersPart } from '../agent-workers-part'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { OrchestrationWorkerServer } from '../../federation/environment-transport'
import { serverSupports } from '../../federation/remote-owned/remote-owned-capabilities'
import { OrchestrationError } from '../../orchestration-error'

export function workerProviderError(
  reason: keyof typeof workerCodexMessages,
  code = 'agent_unconfigured'
): OrchestrationError {
  return new OrchestrationError(code, workerCodexMessages[reason], {
    effectsApplied: false,
    i18nKey: `codexProviders.worker.${reason}`
  })
}

export function localWorkerCodexProviders(
  settings: CodexProvidersSettings,
  selector?: string
): WorkerCodexProviders {
  let id: string | undefined
  if (selector !== undefined) {
    try {
      id = resolveCodexProviderSelector(settings, selector)
    } catch {
      throw workerProviderError('selector')
    }
  }
  const selected = resolveCodexProvider(settings, id)
  if (selector !== undefined && !selected) {
    throw workerProviderError('selector')
  }
  return WorkerCodexProvidersResult.parse({
    ...(selected ? { codexProviderId: selected.id } : {}),
    providers: (settings.codexProviders ?? [])
      .filter((p) => p.enabled)
      .map(({ id, name, model }) => ({
        id,
        name,
        model,
        default: id === settings.defaultCodexProviderId
      }))
  })
}

export async function requireWorkerProviderCapability(
  runtime: OrcaRuntimeService,
  server: OrchestrationWorkerServer
): Promise<void> {
  if (!(await serverSupports(runtime, server, AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY))) {
    throw workerProviderError('unsupported', 'capability_unsupported')
  }
}

export async function remoteWorkerCodexProviders(
  runtime: OrcaRuntimeService,
  server: OrchestrationWorkerServer,
  selector?: string
): Promise<WorkerCodexProviders> {
  await requireWorkerProviderCapability(runtime, server)
  const answer = await runtime.parts.orchestration.callOrchestrationWorkerServer(
    server.environmentId,
    'orchestration.workerCodexProviders',
    { selector },
    ORCHESTRATION_CONTRACT_PREFLIGHT_TIMEOUT_MS,
    undefined,
    { expectedEnvironmentPairingRevision: server.pairingRevision }
  )
  const parsed = WorkerCodexProvidersResult.safeParse(answer)
  if (!parsed.success || (selector !== undefined && !parsed.data.codexProviderId)) {
    throw workerProviderError('unverified')
  }
  return parsed.data
}

export function assertWorkerProviderBinding(agent: unknown, id?: string): void {
  if (agent === THIRD_PARTY_CODEX ? !isCodexProviderId(id) : id !== undefined) {
    throw workerProviderError('mismatch')
  }
}

export type WorkerProviderRuntime = {
  parts: {
    host: Pick<OrcaRuntimeService['parts']['host'], 'requireStore'>
    workers: Pick<AgentWorkersPart, 'validateOrchestrationAgentLauncher'>
  }
}

export function assertWorkerProviderAvailable(
  runtime: WorkerProviderRuntime,
  agent: unknown,
  id?: string
): void {
  assertWorkerProviderBinding(agent, id)
  if (agent === THIRD_PARTY_CODEX) {
    runtime.parts.workers.validateOrchestrationAgentLauncher(THIRD_PARTY_CODEX)
    if (!resolveCodexProvider(runtime.parts.host.requireStore().getSettings(), id)) {
      throw workerProviderError('mismatch')
    }
  }
}

export function assertWorkerContinuation(
  expected: string | undefined,
  agent: unknown,
  id?: string
): void {
  assertWorkerProviderBinding(agent, id)
  if (expected !== id) {
    throw workerProviderError('mismatch')
  }
}

/** Only the execution host knows the selected provider's models and levels. */
export function resolveWorkerCodexLaunch(
  settings: CodexProvidersSettings,
  request: { codexProviderId?: string; model?: string; effort?: string }
): { codexProviderId: string; model: string; effort?: string } {
  const provider = resolveCodexProvider(settings, request.codexProviderId)
  if (!provider) {
    throw workerProviderError(request.codexProviderId === undefined ? 'missing' : 'mismatch')
  }
  const model = request.model ?? provider.model
  if (
    !isCodexProviderModel(model) ||
    (model !== provider.model && !provider.models.includes(model))
  ) {
    throw workerProviderError('model', 'invalid_argument')
  }
  const capabilities = provider.modelCapabilities?.find((row) => row.id === model)
  const effort = request.effort ?? capabilities?.defaultEffort
  if (effort !== undefined && !(capabilities?.efforts ?? CODEX_PROVIDER_EFFORTS).includes(effort)) {
    throw workerProviderError('effort', 'invalid_argument')
  }
  return { codexProviderId: provider.id, model, ...(effort ? { effort } : {}) }
}
