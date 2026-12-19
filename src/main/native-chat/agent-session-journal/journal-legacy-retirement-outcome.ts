import type { z } from 'zod'
import {
  LEGACY_JOURNAL_RETIREMENT_COUNT_BUCKETS,
  type LEGACY_JOURNAL_RETIREMENT_BYTES_BUCKETS,
  type LEGACY_JOURNAL_RETIREMENT_DURATION_BUCKETS,
  legacyJournalRetirementSchema
} from '../../../shared/telemetry/schemas/telemetry-legacy-journal-retirement-schema'
import { LEGACY_SOURCE_INVENTORY, type LegacyProofCounts } from './journal-legacy-retirement-state'

export type LegacyJournalRetirementEvent = z.infer<typeof legacyJournalRetirementSchema>

export type LegacyJournalRetirementOutcome = Pick<
  LegacyJournalRetirementEvent,
  | 'outcome'
  | 'reason'
  | 'defer'
  | 'artifact'
  | 'error'
  | 'delete_step'
  | 'delete_errno'
  | 'deletes'
  | 'completeness'
  | 'resumed'
> & {
  counts: LegacyProofCounts | null
  /** The counts cover every page from the first, so they only grow; never sent. */
  cumulative: boolean
  sourceBytes: number | null
  activeMs: number | null
  elapsedMs: number | null
}

export function legacyJournalRetirementEvent(
  input: Partial<LegacyJournalRetirementOutcome> & Pick<LegacyJournalRetirementOutcome, 'deletes'>
): LegacyJournalRetirementEvent {
  const outcome: LegacyJournalRetirementOutcome = {
    outcome: 'deferred',
    reason: 'none',
    defer: 'none',
    artifact: 'unknown',
    completeness: 'unknown',
    resumed: false,
    counts: null,
    cumulative: false,
    sourceBytes: null,
    activeMs: null,
    elapsedMs: null,
    error: 'none',
    deletes: input.deletes,
    // Undefined optional fields keep their defaults so the event stays valid.
    ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
  }
  const { counts, cumulative: _cumulative, sourceBytes, activeMs, elapsedMs, ...fields } = outcome
  return {
    ...fields,
    inventory_revision: LEGACY_SOURCE_INVENTORY,
    chats_bucket: countBucket(counts?.chats),
    already_converted_bucket: countBucket(counts?.alreadyConverted),
    newly_converted_bucket: countBucket(counts?.newlyConverted),
    deleted_here_bucket: countBucket(counts?.deletedHere),
    drafts_bucket: countBucket(counts?.drafts),
    originals_bucket: countBucket(counts?.originals),
    copies_bucket: countBucket(counts?.copies),
    source_bytes_bucket: bytesBucket(sourceBytes),
    active_ms_bucket: durationBucket(activeMs),
    elapsed_ms_bucket: durationBucket(elapsedMs)
  }
}

export class LegacyJournalRetirementLaunchReport {
  reported = false

  defer(defer: 'not_owner' | 'no_version', deletes: boolean): void {
    if (this.reported) {
      return
    }
    this.reported = true
    const event = legacyJournalRetirementEvent({ defer, deletes })
    logLegacyJournalRetirement(event)
  }
}

function logLegacyJournalRetirement(event: LegacyJournalRetirementEvent): void {
  const result = legacyJournalRetirementSchema.safeParse(event)
  if (result.success) {
    console.warn('[agent-session-journal] old chat journal:', result.data)
  }
}

function countBucket(
  count: number | undefined
): (typeof LEGACY_JOURNAL_RETIREMENT_COUNT_BUCKETS)[number] {
  return count === undefined
    ? 'unknown'
    : count === 0
      ? '0'
      : count <= 10
        ? '1_10'
        : count <= 100
          ? '11_100'
          : count <= 1000
            ? '101_1000'
            : count <= 10_000
              ? '1001_10000'
              : 'gt_10000'
}

const MB = 1024 * 1024
function bytesBucket(
  bytes: number | null
): (typeof LEGACY_JOURNAL_RETIREMENT_BYTES_BUCKETS)[number] {
  return bytes === null
    ? 'unknown'
    : bytes < 100 * MB
      ? 'lt_100mb'
      : bytes < 1024 * MB
        ? '100mb_1gb'
        : bytes < 10 * 1024 * MB
          ? '1gb_10gb'
          : bytes < 50 * 1024 * MB
            ? '10gb_50gb'
            : 'gte_50gb'
}

function durationBucket(
  ms: number | null
): (typeof LEGACY_JOURNAL_RETIREMENT_DURATION_BUCKETS)[number] {
  return ms === null
    ? 'unknown'
    : ms < 1000
      ? 'lt_1s'
      : ms < 10_000
        ? '1s_10s'
        : ms < 60_000
          ? '10s_1m'
          : ms < 600_000
            ? '1m_10m'
            : ms < 3_600_000
              ? '10m_1h'
              : 'gte_1h'
}

export class LegacyJournalRetirementLog {
  private readonly logged = new Set<string>()

  record(
    fields: Partial<LegacyJournalRetirementOutcome> &
      Pick<LegacyJournalRetirementOutcome, 'deletes'>
  ): void {
    const event = legacyJournalRetirementEvent(fields)
    const outcome = JSON.stringify([
      event.outcome,
      event.reason,
      event.defer,
      event.artifact,
      event.error,
      event.deletes,
      event.completeness,
      // A refusal stands whatever the file's size since; only the size of a file still in play is news.
      event.outcome === 'refused' ? null : event.source_bytes_bucket,
      ...(event.delete_step ? [event.delete_step, event.delete_errno] : [])
    ])
    const progress = fields.cumulative
      ? [event.chats_bucket, event.newly_converted_bucket, event.copies_bucket].map((bucket) =>
          LEGACY_JOURNAL_RETIREMENT_COUNT_BUCKETS.indexOf(bucket)
        )
      : []
    const signature = JSON.stringify([outcome, progress])
    // Logged once per launch for each distinct outcome, however often a retry repeats it.
    if (!this.logged.has(signature)) {
      this.logged.add(signature)
      logLegacyJournalRetirement(event)
    }
  }
}
