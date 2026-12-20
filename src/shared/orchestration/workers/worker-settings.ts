import { THIRD_PARTY_CODEX } from '../../agent-launch/catalog/agent-destination'
import {
  CODEX_PROVIDER_EFFORTS,
  isCodexProviderId,
  isCodexProviderModel
} from '../../agent-accounts/codex/codex-providers'

export type WorkerSelection = {
  agent?: typeof THIRD_PARTY_CODEX
  codexProviderId?: string
  model?: string
  effort?: string
}
export type WorkerRuntime = WorkerSelection & { source: 'admitted' }
export type WorkerSettings = {
  requested?: WorkerSelection
  configured?: WorkerSelection
  runtime?: WorkerRuntime
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function workerSelection(
  value: unknown,
  omit?: WorkerSelection
): WorkerSelection | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const { agent, codexProviderId, model, effort } = value
  const selection: WorkerSelection = {}
  if (
    agent === THIRD_PARTY_CODEX &&
    isCodexProviderId(codexProviderId) &&
    codexProviderId !== omit?.codexProviderId
  ) {
    selection.agent = agent
    selection.codexProviderId = codexProviderId
  }
  if (
    typeof model === 'string' &&
    model !== omit?.model &&
    (agent !== THIRD_PARTY_CODEX || isCodexProviderModel(model)) &&
    /^[a-zA-Z0-9_./:@#+[\]-]{1,256}$/.test(model)
  ) {
    selection.model = model
  }
  if (
    typeof effort === 'string' &&
    effort !== omit?.effort &&
    (agent !== THIRD_PARTY_CODEX || CODEX_PROVIDER_EFFORTS.includes(effort)) &&
    /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(effort)
  ) {
    selection.effort = effort
  }
  return selection.codexProviderId || selection.model || selection.effort ? selection : undefined
}

export function workerSettings(startOptions: unknown): WorkerSettings | undefined {
  if (!isRecord(startOptions)) {
    return undefined
  }
  const launch = isRecord(startOptions.launch) ? startOptions.launch : {}
  const configured =
    workerSelection(launch.effective) ??
    (startOptions.agent === THIRD_PARTY_CODEX ? workerSelection(startOptions) : undefined)
  const requested = workerSelection(launch.requested, configured)
  const runtime = startOptions.runtime
  const ran =
    isRecord(runtime) && runtime.source === 'admitted' ? workerSelection(runtime) : undefined
  if (!configured && !requested && !ran) {
    return undefined
  }
  return { requested, configured, runtime: ran ? { source: 'admitted', ...ran } : undefined }
}
