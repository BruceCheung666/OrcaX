import type { CodexAppServerRpc } from './app-server/codex-app-server-session'
import { AgentConversationCopyError } from '../native-chat/conversation-adoption/agent-conversation-copy-error'
import { parseAgentJournalItemKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import { asRecord } from '../ai-vault/parsing/session-record-fields'
import { parseJsonObject } from '../ai-vault/parsing/session-json-object'
import { createLegacyIdentityTracker } from '../native-chat/agent-session-journal/history-import/journal-legacy-identity'
import { readCodexLocalHistory } from '../native-chat/transcript-history/codex/codex-local-history'
import { decodeCodexTranscriptLine } from '../native-chat/transcript-decoding/transcript-line-decoders-codex'

type Root = { id?: string; terminal: boolean; prompt: boolean }

/** Use the importer's physical lineage and identity accounting, including discarded window rows. */
export async function codexForkHistory(input: {
  path: string
  roots: string[]
  codexProviderId?: string
  selectedItemId: string
  turnId?: string
  sessionId: string
  signal?: AbortSignal
  inheritedOnly?: boolean
}) {
  const identity = parseAgentJournalItemKey(input.selectedItemId)
  const tracker = createLegacyIdentityTracker({
    transcriptAgent: 'codex',
    agent: input.codexProviderId !== undefined ? 'codex-third-party' : 'codex',
    sessionId: input.sessionId
  })
  const roots: Root[] = []
  let selected: Root | undefined
  let lineIndex = 0
  let referenceBacked = false
  await readCodexLocalHistory({
    filePath: input.path,
    roots: input.roots,
    codexProviderId: input.codexProviderId,
    visitRecord: ({ record, selected }) => {
      if (selected && record?.type === 'session_meta') {
        referenceBacked = asRecord(record.payload)?.history_base != null
      }
    },
    visit: (line, fallbackId, selectedSegment, recordId) => {
      if (input.inheritedOnly && referenceBacked && selectedSegment) {
        return
      }
      input.signal?.throwIfAborted()
      const tracked = tracker.identify(line, lineIndex++)
      const raw = parseJsonObject(line)
      const payload = asRecord(raw?.payload)
      if (
        raw?.type === 'event_msg' &&
        payload?.type === 'thread_rolled_back' &&
        typeof payload.num_turns === 'number'
      ) {
        roots.splice(Math.max(0, roots.length - payload.num_turns))
        return
      }
      if (raw?.type === 'event_msg' && payload?.type === 'task_started') {
        roots.push({
          id: typeof payload.turn_id === 'string' ? payload.turn_id : undefined,
          terminal: false,
          prompt: false
        })
      }
      const message = decodeCodexTranscriptLine(line, fallbackId, { historyImport: true })
      if (message?.role === 'user') {
        const previous = roots.at(-1)
        if (!previous || (previous.prompt && (!previous.id || previous.terminal))) {
          roots.push({ terminal: false, prompt: true })
        } else {
          previous.prompt = true
        }
      }
      const root = roots.at(-1)
      if (
        root &&
        raw?.type === 'event_msg' &&
        (payload?.type === 'task_complete' || payload?.type === 'turn_aborted') &&
        (!payload.turn_id || payload.turn_id === root.id)
      ) {
        root.terminal = true
      }
      const importedMatch =
        identity?.provider === 'legacy' &&
        identity.recordId ===
          (recordId ?? (tracked.provider === 'legacy' ? tracked.recordId : undefined))
      if (
        root &&
        ((importedMatch && message?.role === 'assistant') ||
          (input.turnId && root.id === input.turnId))
      ) {
        if (selected && selected !== root) {
          return unverifiableCodexFork()
        }
        selected = root
      }
    }
  })
  const index = selected ? roots.indexOf(selected) : -1
  if (index < 0) {
    return unverifiableCodexFork()
  }
  return { roots, index, selected: roots[index] }
}

export function unverifiableCodexFork(): never {
  throw new AgentConversationCopyError('Codex could not verify the copied chat.')
}

export async function codexForkTurns(
  rpc: CodexAppServerRpc,
  threadId: string,
  through: number | string
): Promise<{ id: string; status?: unknown }[]> {
  const all: { id: string; status?: unknown }[] = []
  let cursor: string | null = null
  const seen = new Set<string>()
  do {
    const page = asRecord(
      await rpc.request('thread/turns/list', {
        threadId,
        cursor,
        sortDirection: 'asc',
        limit: 100,
        itemsView: 'summary'
      })
    )
    if (!Array.isArray(page?.data)) {
      return unverifiableCodexFork()
    }
    for (const raw of page.data) {
      const turn = asRecord(raw)
      if (typeof turn?.id !== 'string') {
        return unverifiableCodexFork()
      }
      all.push({ id: turn.id, status: turn.status })
      if (turn.id === through) {
        return all
      }
    }
    if (page.nextCursor != null && (typeof page.nextCursor !== 'string' || !page.nextCursor)) {
      return unverifiableCodexFork()
    }
    cursor = typeof page.nextCursor === 'string' ? page.nextCursor : null
    if (cursor && seen.has(cursor)) {
      return unverifiableCodexFork()
    }
    if (cursor) {
      seen.add(cursor)
    }
  } while (cursor && (typeof through === 'string' || all.length < through))
  return all
}
