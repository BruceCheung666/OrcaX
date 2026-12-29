import { z } from 'zod'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import { codexProviderRecordingMatches } from '#shared/agent-launch/startup/codex-provider-destination'
import { isCodexProviderId } from '#shared/agent-accounts/codex/codex-providers'
import { lazyZodSchema } from '#shared/schema/lazy-zod-schema'
import { workerProviderError } from './worker-codex-provider'
import { OrchestrationError } from '../../orchestration-error'
import { workerCodexMessages } from '#shared/orchestration/workers/worker-codex-providers'

const RecordedSelection = lazyZodSchema(() =>
  z
    .object({
      agent: z.string().nullish(),
      codexProviderId: z.unknown().optional(),
      model: z.string().nullish(),
      effort: z.string().nullish()
    })
    .nullish()
)

const RecordedStartOptions = lazyZodSchema(() =>
  z.looseObject({
    agent: z.string().nullish(),
    codexProviderId: z.unknown().optional(),
    resolvedWorktreeId: z.string().nullish(),
    launch: z
      .looseObject({
        requested: RecordedSelection,
        effective: RecordedSelection
      })
      .nullish()
  })
)

export type RecordedWorkerLaunchOptions = {
  agent?: string
  requestedAgent?: string
  codexProviderId?: string
  model?: string
  effort?: string
  effective?: { model?: string; effort?: string }
  resolvedWorktreeId?: string
}

const nonEmptyOption = (value: string | null | undefined): string | undefined =>
  value?.trim() || undefined

export function parseRecordedWorkerLaunchOptions(raw: string): RecordedWorkerLaunchOptions {
  let decoded: unknown
  try {
    decoded = JSON.parse(raw)
  } catch {
    return unrecognizedLaunch(raw)
  }
  const parsed = RecordedStartOptions.safeParse(decoded)
  if (!parsed.success) {
    return unrecognizedLaunch(JSON.stringify(decoded))
  }
  const requested = parsed.data.launch?.requested
  const requestedAgent = nonEmptyOption(requested?.agent)
  const effective = parsed.data.launch?.effective
  const agent = nonEmptyOption(parsed.data.agent) ?? requestedAgent
  const thirdParty =
    agent === THIRD_PARTY_CODEX ||
    effective?.agent === THIRD_PARTY_CODEX ||
    requestedAgent === THIRD_PARTY_CODEX
  const id = parsed.data.codexProviderId
  const hasBinding =
    thirdParty ||
    id !== undefined ||
    requested?.codexProviderId !== undefined ||
    effective?.codexProviderId !== undefined
  if (
    hasBinding &&
    (!thirdParty ||
      !isCodexProviderId(id) ||
      (agent && agent !== THIRD_PARTY_CODEX) ||
      [requested, effective].some(
        (choice) =>
          (choice?.agent && choice.agent !== THIRD_PARTY_CODEX) ||
          (choice?.codexProviderId !== undefined && choice.codexProviderId !== id)
      ))
  ) {
    throw workerProviderError('mismatch')
  }
  return {
    agent: thirdParty ? THIRD_PARTY_CODEX : agent,
    requestedAgent,
    ...(isCodexProviderId(id) ? { codexProviderId: id } : {}),
    model:
      nonEmptyOption(requested?.model) ??
      (thirdParty ? nonEmptyOption(effective?.model) : undefined),
    effort:
      nonEmptyOption(requested?.effort) ??
      (thirdParty ? nonEmptyOption(effective?.effort) : undefined),
    effective: {
      model: nonEmptyOption(effective?.model),
      effort: nonEmptyOption(effective?.effort)
    },
    resolvedWorktreeId: nonEmptyOption(parsed.data.resolvedWorktreeId)
  }
}

function unrecognizedLaunch(raw: string): RecordedWorkerLaunchOptions {
  if (raw.includes(THIRD_PARTY_CODEX) || raw.includes('codexProviderId')) {
    throw workerProviderError('mismatch')
  }
  return {}
}

export function assertWorkerOutputProvider(expected: string | undefined, output: unknown): void {
  const row = output && typeof output === 'object' ? output : {}
  const id = 'codexProviderId' in row ? row.codexProviderId : undefined
  const provider = 'provider' in row ? row.provider : undefined
  if (
    id !== expected ||
    (expected === undefined
      ? provider === THIRD_PARTY_CODEX
      : !isCodexProviderId(expected) ||
        !(
          'source' in row &&
          (row.source === 'terminal' ||
            (row.source === 'transcript' && provider === THIRD_PARTY_CODEX))
        ))
  ) {
    throw new OrchestrationError('source_changed', workerCodexMessages.sourceChanged, {
      i18nKey: 'codexProviders.worker.sourceChanged'
    })
  }
}

export function recordedWorkerProviderMatches(
  startOptions: string | undefined,
  session: { agent?: unknown; codexProviderId?: string },
  attachmentId?: string
): boolean {
  try {
    const id = startOptions
      ? parseRecordedWorkerLaunchOptions(startOptions).codexProviderId
      : attachmentId
    return codexProviderRecordingMatches(session.agent, session.codexProviderId, id)
  } catch {
    return false
  }
}
