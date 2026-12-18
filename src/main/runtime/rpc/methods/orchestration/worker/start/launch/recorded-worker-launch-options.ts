import { z } from 'zod'
import { isCodexProfileId } from '../../../../../../../../shared/agent-accounts/codex/codex-profiles'
import { lazyZodSchema } from '../../../../../../../../shared/schema/lazy-zod-schema'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'

const RecordedStartOptions = lazyZodSchema(() =>
  z.looseObject({
    agent: z.string().nullish(),
    resolvedWorktreeId: z.string().nullish(),
    launch: z
      .looseObject({
        requested: z
          .looseObject({
            agent: z.string().nullish(),
            codexProfileId: z.unknown().optional(),
            model: z.string().nullish(),
            effort: z.string().nullish()
          })
          .nullish()
      })
      .nullish()
  })
)

export type RecordedWorkerLaunchOptions = {
  codexProfileId?: string
  agent?: string
  requestedAgent?: string
  model?: string
  effort?: string
  resolvedWorktreeId?: string
}

const nonEmptyOption = (value: string | null | undefined): string | undefined =>
  value?.trim() || undefined

export function parseRecordedWorkerLaunchOptions(raw: string): RecordedWorkerLaunchOptions {
  let decoded: unknown
  try {
    decoded = JSON.parse(raw)
  } catch {
    decoded = null
  }
  const parsed = RecordedStartOptions.safeParse(decoded)
  const requested = parsed.data?.launch?.requested
  if (
    (requested?.codexProfileId === undefined && raw.includes('"codexProfileId"')) ||
    (requested?.codexProfileId !== undefined &&
      (!isCodexProfileId(requested.codexProfileId) || requested.agent !== 'codex'))
  ) {
    throw new OrchestrationError('invalid_argument', 'The recorded Codex profile ID is invalid.')
  }
  if (!parsed.success) {
    return {}
  }
  const requestedAgent = nonEmptyOption(requested?.agent)
  return {
    agent: nonEmptyOption(parsed.data.agent) ?? requestedAgent,
    requestedAgent,
    ...(requested?.codexProfileId ? { codexProfileId: requested.codexProfileId } : {}),
    model: nonEmptyOption(requested?.model),
    effort: nonEmptyOption(requested?.effort),
    resolvedWorktreeId: nonEmptyOption(parsed.data.resolvedWorktreeId)
  }
}
