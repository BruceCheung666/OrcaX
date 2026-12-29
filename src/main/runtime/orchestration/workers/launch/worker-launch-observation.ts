import type { WorkerStartReceipt } from '#shared/orchestration/workers/orchestration-worker-start-result'
import { z } from 'zod'
import { redactValue } from '#shared/observability/redactor'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import {
  isCodexProviderId,
  isCodexProviderModel,
  CODEX_PROVIDER_EFFORTS
} from '#shared/agent-accounts/codex/codex-providers'
import { workerCodexMessages } from '#shared/orchestration/workers/worker-codex-providers'
import { OrchestrationError } from '../../orchestration-error'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { OrchestrationDb } from '../../db/orchestration-db'
import { AGENT_TYPE_MAX_LENGTH } from '../../../../../shared/agent-status/contracts/agent-status-field-normalization'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { salvagedOptional } from '../../../../../shared/validation/zod-salvage'

const object = lazyZodSchema(() => z.record(z.string(), z.unknown()))
const selection = lazyZodSchema(() =>
  z.object({
    agent: salvagedOptional('agent', z.string().min(1).max(AGENT_TYPE_MAX_LENGTH).nullable()),
    codexProviderId: salvagedOptional('codexProviderId', z.string().refine(isCodexProviderId)),
    model: salvagedOptional('model', z.string().nullable()),
    effort: salvagedOptional('effort', z.string().nullable())
  })
)
const launch = lazyZodSchema(() =>
  z.object({
    requested: salvagedOptional('requested', selection),
    effective: salvagedOptional('effective', selection)
  })
)

/** Display knowledge is independent of executable launch choices and independently salvageable. */
export function workerLaunchAgent(value: unknown): string | null {
  const parsed = launch.safeParse(value)
  return parsed.success
    ? parsed.data.effective?.agent || parsed.data.requested?.agent || null
    : null
}

const providerSelection = lazyZodSchema(() =>
  z.object({
    agent: z.literal(THIRD_PARTY_CODEX),
    codexProviderId: z.string().refine(isCodexProviderId),
    model: z.string().refine(isCodexProviderModel).nullable(),
    effort: z
      .string()
      .refine((value) => CODEX_PROVIDER_EFFORTS.includes(value))
      .nullable()
  })
)

export function withWorkerReceiptProvider(value: WorkerStartReceipt): WorkerStartReceipt {
  const receipt = object.safeParse(value).data
  const chosen = launch.safeParse(receipt?.launch).data?.effective
  return chosen?.agent === THIRD_PARTY_CODEX && chosen.codexProviderId
    ? { ...value, codexProviderId: chosen.codexProviderId }
    : value
}

export function verifiedWorkerProviderReceipt(expected: string, value: unknown): unknown {
  const receipt = object.safeParse(redactValue(value)).data
  const parsed = launch.safeParse(receipt?.launch)
  const requested = providerSelection.safeParse(parsed.data?.requested)
  const effective = providerSelection.safeParse(parsed.data?.effective)
  if (
    !receipt ||
    (receipt.agent != null && receipt.agent !== THIRD_PARTY_CODEX) ||
    (receipt.codexProviderId !== undefined && receipt.codexProviderId !== expected) ||
    !requested.success ||
    !effective.success ||
    requested.data.codexProviderId !== expected ||
    effective.data.codexProviderId !== expected
  ) {
    throw new OrchestrationError('operation_unknown', workerCodexMessages.unverified, {
      dispatchId: typeof receipt?.dispatchId === 'string' ? receipt.dispatchId : undefined,
      i18nKey: 'codexProviders.worker.unverified'
    })
  }
  return {
    ...receipt,
    codexProviderId: expected,
    launch: { requested: requested.data, effective: effective.data }
  }
}

export function workerLaunchModel(value: unknown): string | null {
  const effective = launch.safeParse(value).data?.effective
  if (effective?.agent === THIRD_PARTY_CODEX && !isCodexProviderModel(effective.model)) {
    return null
  }
  return effective?.model || null
}

export function workerStartOptions(json: string): Record<string, unknown> {
  try {
    return object.parse(JSON.parse(json))
  } catch {
    return {}
  }
}

export function workerStartOptionsAgentValue(value: unknown): string | null {
  const parsed = object.safeParse(value)
  if (!parsed.success) {
    return null
  }
  const options = parsed.data
  return workerLaunchAgent(options.launch) || (isTuiAgent(options.agent) ? options.agent : null)
}

export function workerStartOptionsAgent(json: string): string | null {
  return workerStartOptionsAgentValue(workerStartOptions(json))
}

/** Enrich the existing launch concept without rewriting the person's selector or preferences. */
export function mergeWorkerLaunchObservation(json: string, observation: unknown): string {
  let options: Record<string, unknown>
  try {
    options = object.parse(JSON.parse(json))
  } catch {
    return json
  }
  const decoded = launch.safeParse(observation)
  if (!decoded.success) {
    return json
  }
  const saved = object.safeParse(options.launch)
  const previous = saved.success ? saved.data : {}
  const requested = object.safeParse(previous.requested)
  const requestedFields = requested.success ? requested.data : {}
  const requestedAgent = selection.safeParse(requestedFields)
  const acquired = decoded.data.requested?.agent
  const effective = decoded.data.effective
  if (
    (options.codexProviderId !== undefined &&
      effective?.agent &&
      (effective.agent !== THIRD_PARTY_CODEX ||
        effective.codexProviderId !== options.codexProviderId)) ||
    (effective?.agent === THIRD_PARTY_CODEX && !isCodexProviderId(effective.codexProviderId))
  ) {
    return json
  }
  const priorEffective = object.safeParse(previous.effective)
  const effectiveBefore = priorEffective.success ? priorEffective.data : {}
  const effectiveFields = effective
    ? Object.fromEntries(
        Object.entries(effective).filter(
          ([key, value]) => value !== undefined && (value !== null || effectiveBefore[key] == null)
        )
      )
    : {}
  return JSON.stringify({
    ...options,
    ...(effective?.agent === THIRD_PARTY_CODEX && effective.codexProviderId
      ? { codexProviderId: effective.codexProviderId }
      : {}),
    launch: {
      ...previous,
      ...(acquired && !(requestedAgent.success && requestedAgent.data.agent)
        ? { requested: { ...requestedFields, agent: acquired } }
        : {}),
      ...(Object.keys(effectiveFields).length
        ? {
            effective: {
              ...effectiveBefore,
              ...effectiveFields
            }
          }
        : {})
    }
  })
}

export function logWorkerLaunchObservationFailure(error: unknown): void {
  try {
    console.warn(
      '[orchestration] worker launch observation failed',
      redactValue(error instanceof Error ? error.message : error)
    )
  } catch {
    // Display bookkeeping cannot change a user's action.
  }
}

export function recordWorkerLaunchObservation(
  db: OrchestrationDb,
  dispatchId: string,
  observation: unknown
): void {
  try {
    db.workerDispatches.mergeWorkerStartOptions(dispatchId, (json) =>
      mergeWorkerLaunchObservation(json, observation)
    )
  } catch (error) {
    logWorkerLaunchObservationFailure(error)
  }
}
