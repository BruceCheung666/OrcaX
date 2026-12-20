import type { QueueSendGate } from './structured-agent-session-queued-gate'
export { structuredQueueSendGate } from './structured-agent-session-queued-gate'
import {
  QUEUED_MESSAGE_PAUSED_SEND_FAILED,
  type AgentSessionQueueBatchBlock,
  type AgentSessionQueuedMessage,
  type AgentSessionQueuePause
} from '../../../../shared/agent-session/requests/agent-session-queued-message-wire'
import type { SqlAgentSessionJournal as AgentSessionJournal } from '../../agent-session-journal/journal-sql-store'
import {
  journalDomainAdmittedPersonal,
  type QueuedMessageRow
} from '../../agent-session-journal/queued-messages/queued-message-table'
import {
  queueBatchRevision,
  queuePauseHolding,
  queuePauseLiftOnItsWay,
  visibleResumableQueuePause,
  type DerivedQueuePause
} from '../../agent-session-journal/queued-messages/queued-message-pause'
import { structuredQueuePauses } from './structured-agent-session-queued-pause'
import { journalSubmissionIsPersonal } from '../../agent-session-journal/submissions/journal-submission-fold'
import { isAgentSessionProviderSwitchReleased } from '../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release'
import { queueBatchCompatibility } from '../../../../shared/agent-session/view/structured-agent-session-queue-batch'
import { queuedMessageShowsAsCard } from '../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { queuedMessageIsWaitingAgentMail } from '../../../../shared/agent-session/view/structured-agent-session-waiting-agent-mail'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { isBotGroupMemberSession } from '../../../../shared/bots/bot-group'

export type QueuePublication = {
  queuedMessages: AgentSessionQueuedMessage[]
  queuePause: AgentSessionQueuePause | null
  /** Bridge the turn-end/handoff gap with the drain’s next card. */
  nextQueuedMessageId: string | null
}

/** Conversion holds are separate from queue pauses, which may cover only older cards. */
function computePublishedQueuedMessages(
  rows: readonly QueuedMessageRow[],
  pauses: readonly DerivedQueuePause[],
  publishTargetAgent: boolean
): AgentSessionQueuedMessage[] {
  const published: AgentSessionQueuedMessage[] = []
  for (const row of rows) {
    if (row.state !== 'waiting' && row.state !== 'returned') {
      continue
    }
    const held = row.state === 'waiting' && row.holdReason !== null
    const steers =
      row.state === 'waiting' &&
      !held &&
      row.deliveryMode === 'steer' &&
      row.unattended === false &&
      row.body.command === undefined
    const { itemOwner } = row.body
    const returnedRejection = row.state === 'returned' ? row.returnedRejection : null
    let body = row.body
    if (itemOwner !== undefined) {
      const { itemOwner: _owner, ...wireBody } = body
      body = wireBody
    }
    published.push({
      messageId: row.messageId,
      position: row.position,
      body,
      state: row.state,
      queuePaused: queuePauseHolding(pauses, row) !== undefined,
      ...(!journalDomainAdmittedPersonal(row) ? { unattended: true as const } : {}),
      ...(itemOwner ? { itemOwner } : {}),
      ...(held ? { paused: true as const } : {}),
      // Unknown stored reasons remain plain holds.
      ...(held && row.holdReason === QUEUED_MESSAGE_PAUSED_SEND_FAILED
        ? { pausedReason: row.holdReason }
        : {}),
      ...(row.state === 'returned' ? { returnedReason: row.returnedReason } : {}),
      ...(returnedRejection ? { returnedRejection } : {}),
      ...(steers ? { steers: true as const } : {}),
      ...(row.targetSelection && (publishTargetAgent || row.targetSelection.codexProviderId)
        ? {
            targetAgent: row.targetSelection.agent,
            ...(row.targetSelection.codexProviderId
              ? { codexProviderId: row.targetSelection.codexProviderId }
              : {})
          }
        : {})
    })
  }
  return published
}

type ListMemo = {
  key: string
  floor: string
  serialized: string
  list: AgentSessionQueuedMessage[]
  rows: QueuedMessageRow[]
  pauses: DerivedQueuePause[]
}
/** Stable identity avoids repeated serialization on token frames. */
const listMemos = new WeakMap<AgentSessionJournal, ListMemo>()
const publications = new WeakMap<AgentSessionJournal, QueuePublication>()
const batchSourceLists = new WeakMap<AgentSessionQueuedMessage[], AgentSessionQueuedMessage[]>()

/** A batch-only metadata change keeps the same image source relationships. */
export function queueBatchSourceList(cards: AgentSessionQueuedMessage[]) {
  return batchSourceLists.get(cards) ?? cards
}
const batchMemos = new WeakMap<
  AgentSessionQueuedMessage[],
  {
    key: string
    compatibility: AgentSessionQueueBatchBlock | undefined
    block: AgentSessionQueueBatchBlock | undefined
    list: AgentSessionQueuedMessage[]
  }
>()

function publishBatchBlock(
  { list, rows }: ListMemo,
  paused: boolean,
  record: Pick<
    AgentSessionRecord,
    'provider' | 'codexProviderId' | 'providerSwitchedAtFence'
  > | null,
  currentBlock: AgentSessionQueueBatchBlock | undefined
): AgentSessionQueuedMessage[] {
  const first = list[0]
  if (!first?.batchRevision) {
    return list
  }
  const currentAgent = record?.provider
  const picksApply = isAgentSessionProviderSwitchReleased()
  const switchedAtFence = record?.providerSwitchedAtFence
  const key = `${Number(paused)}:${currentAgent ?? ''}:${record?.codexProviderId ?? ''}:${Number(picksApply)}:${switchedAtFence ?? ''}`
  const prior = batchMemos.get(list)
  const same = prior?.key === key
  let compatibility = prior?.compatibility
  if (!same) {
    const shown = new Set(
      list
        .filter(
          (card) => queuedMessageShowsAsCard(card, paused) && !queuedMessageIsWaitingAgentMail(card)
        )
        .map((card) => card.messageId)
    )
    compatibility = queueBatchCompatibility(
      rows.filter((row) => shown.has(row.messageId)),
      currentAgent,
      picksApply,
      switchedAtFence,
      record?.codexProviderId
    ).block
  }
  const block = currentBlock ?? compatibility
  if (same && prior.block === block) {
    return prior.list
  }
  const next = !block
    ? list
    : prior?.block === block
      ? prior.list
      : [{ ...first, batchBlock: block }, ...list.slice(1)]
  if (next !== list) {
    batchSourceLists.set(next, list)
  }
  batchMemos.set(list, { key, compatibility, block, list: next })
  return next
}

async function publishedQueueRows(journal: AgentSessionJournal): Promise<ListMemo> {
  const picksApply = isAgentSessionProviderSwitchReleased()
  const key = `${journal.queuedMessages.revision()}:${Number(picksApply)}`
  const floor = JSON.stringify(journal.reopenFloor())
  const memo = listMemos.get(journal)
  if (memo && memo.key === key && memo.floor === floor) {
    return memo
  }
  const rows = await journal.queuedMessages.list()
  const pauses = await structuredQueuePauses(journal)
  const list = computePublishedQueuedMessages(rows, pauses, picksApply)
  if (list.length >= 2) {
    list[0]!.batchRevision = queueBatchRevision(journal.physicalCursor().epoch, rows, pauses)
  }
  const serialized = JSON.stringify(list)
  const next = {
    key,
    floor,
    serialized,
    list: memo?.serialized === serialized ? memo.list : list,
    rows,
    pauses
  }
  listMemos.set(journal, next)
  return next
}

/** Compare presence first, including unknown reasons. */
function sameQueuePause(
  previous: { reason?: string } | null,
  next: { reason?: string } | null
): boolean {
  return (previous === null) === (next === null) && previous?.reason === next?.reason
}

/** `inLane`: the caller already holds the chat's command lane, which is not reentrant. Null when
 *  live authority moved during the read. */
export async function readQueuePublication(
  journal: AgentSessionJournal,
  gate: QueueSendGate,
  inLane = false
): Promise<QueuePublication | null> {
  const read = async () => {
    const memo = await publishedQueueRows(journal)
    const { rows: cardRows, pauses } = memo
    const personal = { queue: { cards: new Map(cardRows.map((row) => [row.messageId, row])) } }
    const resumable = visibleResumableQueuePause(pauses, cardRows)
    // The input order indexes pending sends, so a held queue never rescans history.
    const input = await gate(journal, cardRows)
    if (!input) {
      return null
    }
    const { state } = input
    const sending = state.owedSendingSubmissions
    const pause =
      resumable &&
      !queuePauseLiftOnItsWay(
        resumable,
        sending,
        // Only the person's send lifts a Stop or restart hold; pending mail cannot hide the bar.
        (submission) =>
          resumable.reason === 'failed' || journalSubmissionIsPersonal(personal, submission)
      )
        ? resumable
        : null
    const working = input.work.activeTurnId() !== null || state.owedEnteredSubmissions.length > 0
    const queuePause =
      pause && pause.reason !== 'cleared' && (pause.reason !== 'failed' || !working)
        ? { reason: pause.reason }
        : null
    const nextQueuedMessageId = input.selected?.messageId ?? null
    const record = input.record
    const batchBlock = !record
      ? 'unavailable'
      : isBotGroupMemberSession(record.sessionId)
        ? 'separate'
        : journal.queuedMessages.editLeases.hasActiveLease()
          ? 'editing'
          : undefined
    const queuedMessages = publishBatchBlock(memo, resumable !== null, record, batchBlock)
    const previous = publications.get(journal)
    if (
      previous &&
      previous.queuedMessages === queuedMessages &&
      sameQueuePause(previous.queuePause, queuePause) &&
      previous.nextQueuedMessageId === nextQueuedMessageId
    ) {
      return previous
    }
    const publication = { queuedMessages, queuePause, nextQueuedMessageId }
    publications.set(journal, publication)
    return publication
  }
  return inLane ? read() : journal.readInOrder(read)
}

/** Closing handles return no claim instead of failing streams/history reads. */
export async function tryReadQueuePublication(
  journal: AgentSessionJournal | undefined,
  gate: QueueSendGate,
  inLane = false
): Promise<QueuePublication | null | undefined> {
  try {
    return journal ? await readQueuePublication(journal, gate, inLane) : undefined
  } catch {
    return undefined
  }
}
