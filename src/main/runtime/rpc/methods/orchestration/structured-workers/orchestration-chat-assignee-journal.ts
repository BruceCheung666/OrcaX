import { projectStructuredItemToNativeChat } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import { createWorkerOutputSourceIdentity } from '../../../../orchestration/workers/transcripts/worker-output-cursor'
import type { StructuredLineageJournalPage } from '../../../../orchestration/workers/archives/structured-worker-journal-page'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { chatAssigneeSessionId } from '../../../../orchestration/workers/lifecycle/chat-assignee'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { readAgentSessionRecordStore } from '../../../../orchestration/addressing/session-lineage/structured-session-lineage'
import type { StructuredWorkerIdentity } from '../../../../orchestration/terminal-authority/structured-sessions/structured-worker-identity'

/** What a worker transcript read needs of the session it reads, and what its cursor is bound to. */
export type StructuredJournalSource = Pick<
  StructuredWorkerIdentity,
  'sessionId' | 'processIncarnation' | 'paneKey' | 'codexProviderId'
>

/** Read the chat's entire /clear lineage from its root and bind the cursor there; null for non-chat assignees. */
export function chatAssigneeJournal(
  db: OrchestrationDb,
  dispatchId: string
): { source: StructuredJournalSource; agent: AgentType } | null {
  const handle =
    db.getWorkerDispatch(dispatchId)?.agent_terminal_handle ??
    db.getDispatchContextById(dispatchId)?.assignee_handle
  const chat = chatAssigneeSessionId(handle)
  if (!handle || !chat) {
    return null
  }
  const root = readAgentSessionRecordStore()?.getRecord(chat)
  if (!root) {
    throw new OrchestrationError(
      'transcript_required',
      `The transcript for Dispatch ${dispatchId} could not be read; this host has no record of its chat.`
    )
  }
  // The chat's address stands in for a worker's pane and incarnation: it is its whole identity.
  return {
    source: {
      sessionId: chat,
      processIncarnation: handle,
      paneKey: handle,
      codexProviderId: root.codexProviderId
    },
    agent: root.provider
  }
}

/** Anchor cursors to the oldest item and the ids/revisions of messages below position.
 * Journal messages mutate or appear in place, so oldest-item-only misses omissions/duplicates.
 * Hash only the consumed prefix: unseen tail growth must not invalidate active readers; oldest-item changes still detect window slides. */
export function structuredJournalPrefixIdentity(args: {
  identity: StructuredJournalSource
  page: StructuredLineageJournalPage
  position: number
}): string {
  // Namespace successor items by session because /clear copies drafts; keep root ids bare for earlier cursors.
  const itemKey = (index: number): string => {
    const itemId = args.page.items[index]?.itemId ?? ''
    const sessionId = args.page.sessionIds[index]
    return sessionId === undefined || sessionId === args.identity.sessionId
      ? itemId
      : `${sessionId}/${itemId}`
  }
  // Fingerprint message-producing items in projection order; bounded output is their prefix.
  const projected = args.page.items.flatMap((item, index) =>
    projectStructuredItemToNativeChat(item) === null ? [] : [{ index, revision: item.revision }]
  )
  return createWorkerOutputSourceIdentity([
    'structured-journal',
    args.identity.processIncarnation,
    args.identity.paneKey,
    ...(args.identity.codexProviderId ? [args.identity.codexProviderId] : []),
    args.page.items.length > 0 ? itemKey(0) : '',
    ...projected
      .slice(0, args.position)
      .flatMap(({ index, revision }) => [itemKey(index), String(revision)])
  ])
}
