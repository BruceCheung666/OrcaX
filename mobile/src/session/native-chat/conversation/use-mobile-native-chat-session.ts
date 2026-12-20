import { validSessionDestination } from '../../../../../src/shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { useCallback, useEffect, useRef, useState } from 'react'
import { EMPTY_NATIVE_CHAT_TRANSCRIPT } from '../../../../../src/shared/native-chat/transcript/messages/native-chat-transcript-retention'
import {
  createNativeChatMerger,
  replaceList
} from '../../../../../src/shared/native-chat/transcript/streaming/native-chat-merge'
import type {
  NativeChatMessage,
  NativeChatTurnLifecycle
} from '../../../../../src/shared/native-chat/native-chat-types'
import { buildNativeChatSubscriptionId } from '../../../../../src/shared/native-chat/transcript/streaming/native-chat-stream-unsubscribe'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import * as pages from '../agent-session/mobile-native-chat-page-read-operations'
import {
  applyMobileNativeChatStreamFrame,
  type MobileNativeChatStreamFrame
} from '../transcript/ingestion/mobile-native-chat-stream-frame'
import { randomV4Uuid } from '../../../platform/random-v4-uuid'
import { useMobileOlderPageLoader } from '../transcript/ingestion/use-mobile-older-page-loader'
import * as cache from '../transcript/persistence/mobile-native-chat-transcript-cache'
import { terminalChatTranscriptIdentity } from '../transcript/persistence/mobile-native-chat-transcript-store'
import { noteChatTranscript } from '../transcript/persistence/mobile-native-chat-transcript-writer'
import { useStoredChatTranscript } from '../transcript/persistence/use-stored-chat-transcript'

import type {
  MobileNativeChatStatus,
  MobileNativeChatSession
} from '../status/mobile-native-chat-session-status'

export type { MobileNativeChatSession }

const INITIAL_LIMIT = 40
// Retain paged history across contiguous replay; ordered read windows replace while live appends merge by id.
export function useMobileNativeChatSession(args: {
  client: RpcClient | null
  // Resubscribe after transport loss while keeping cached rows visible through the outage.
  connected?: boolean
  /** Stable host/workspace source; unlike `client`, it survives manual reconnect. */
  sourceIdentity: string
  agent: string | null
  codexProviderId?: string
  sessionId: string | null
  transcriptPath: string | null
}): MobileNativeChatSession {
  const {
    client,
    connected = true,
    sourceIdentity,
    agent,
    sessionId,
    transcriptPath,
    codexProviderId
  } = args
  const hasDestination = !!agent && validSessionDestination(agent, codexProviderId)
  const [messages, setMessages] = useState<NativeChatMessage[]>([])
  const identity = terminalChatTranscriptIdentity(
    sourceIdentity,
    agent,
    sessionId,
    transcriptPath,
    codexProviderId
  )
  const initialStatus: MobileNativeChatStatus =
    !client || !agent ? 'idle' : !sessionId ? 'waiting-session' : 'loading'
  // Tag settled outcomes by identity so a switched tab cannot inherit the previous transcript’s verdict.
  const [read, setRead] = useState<{
    client: RpcClient
    identity: string
    status: MobileNativeChatStatus
    // This read failed before it could confirm the cached rows on screen.
    rowsUnconfirmed?: boolean
  } | null>(null)
  // Discard settled state as soon as identity/client changes; view toggles must not revive ready over cleared rows.
  let current = read
  if (current !== null && (current.identity !== identity || current.client !== client)) {
    current = null
    setRead(null)
  }
  // Missing client/agent/session outranks previously settled outcomes.
  const settled = initialStatus === 'loading' ? current : null
  const status = settled ? settled.status : initialStatus
  const [error, setError] = useState<string | undefined>(undefined)
  const [lifecycle, setLifecycle] = useState<{
    identity: string
    lifecycle: NativeChatTurnLifecycle | undefined
  } | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const { phase: olderPages, load: loadOlderPages, supersede } = useMobileOlderPageLoader()
  const beforeOffsetRef = useRef<number | null>(null)
  // Cache the id index so live appends cost incoming rows rather than rescanning all history.
  const mergerRef = useRef(createNativeChatMerger())
  const limitRef = useRef(INITIAL_LIMIT)
  const identityRef = useRef(identity)
  identityRef.current = identity
  // Only the first real snapshot establishes the base; subsequent snapshots are reconnect replays.
  const snapshotSeenRef = useRef(false)
  const settledReady = settled?.status === 'ready'
  useEffect(() => {
    if (settledReady) {
      const beforeOffset = beforeOffsetRef.current
      cache.cacheMobileNativeChatTranscript(identity, { messages, hasMore, beforeOffset })
      noteChatTranscript(
        identity,
        messages,
        () => client?.getState() === 'connected',
        (savedAt) => ({ kind: 'terminal', savedAt, messages, hasMore, beforeOffset })
      )
    }
  }, [client, identity, messages, hasMore, settledReady])
  const readingStore = useStoredChatTranscript({
    // A tab that names no session (or a structured one) has no copy of its own.
    identity: hasDestination && sessionId ? identity : null,
    read: !cache.mobileNativeChatTranscriptCache.has(identity),
    turnSettled:
      settledReady && (lifecycle?.identity !== identity || lifecycle.lifecycle?.state !== 'working')
  })

  const setList = useCallback((next: readonly NativeChatMessage[]) => {
    replaceList(mergerRef.current, next)
    setMessages(mergerRef.current.list)
  }, [])

  useEffect(() => {
    let cancelled = false
    // Invalidate pages before early idle/waiting returns can clear their source.
    supersede()
    limitRef.current = INITIAL_LIMIT
    snapshotSeenRef.current = false
    const cached = readingStore ? undefined : cache.heldMobileNativeChatTranscript(identity)
    if (cached && !cache.mobileNativeChatTranscriptCache.has(identity)) {
      cache.cacheMobileNativeChatTranscript(identity, cached)
    }
    const resumeAfter = cached ? cache.mobileNativeChatResumePoint(cached.messages) : null
    const holdsCachedRows = Boolean(cached?.messages.length)
    setList(cached?.messages ?? EMPTY_NATIVE_CHAT_TRANSCRIPT)
    setRead(null)
    setError(undefined)
    setHasMore(cached?.hasMore ?? false)
    beforeOffsetRef.current = cached?.beforeOffset ?? null
    if (!client || !connected || !hasDestination || !sessionId || readingStore) {
      return
    }

    const unsubscribe = client.subscribe(
      'nativeChat.subscribe',
      {
        agent,
        ...(codexProviderId ? { codexProviderId } : {}),
        sessionId,
        limit: limitRef.current,
        // Use a distinct token per screen so another viewer cannot evict this host feed.
        subscriptionId: buildNativeChatSubscriptionId(agent, sessionId, randomV4Uuid()),
        capabilities: { transcriptPending: 1, transcriptSourceOrder: 1 },
        ...(transcriptPath ? { transcriptPath } : {}),
        ...(resumeAfter ? { resumeAfter } : {})
      },
      (raw) => {
        if (cancelled) {
          return
        }
        const frame = raw as MobileNativeChatStreamFrame
        // No file yet says nothing about rows this subscription already holds: unsettle the read, keep the rows.
        if (resumeAfter && frame.type === 'snapshot' && frame.pending) {
          setRead({ client, identity, status: 'awaiting-transcript' })
          return
        }
        const applied = applyMobileNativeChatStreamFrame({
          merger: mergerRef.current,
          frame,
          // Bound by retained capacity, not the read page, so busy turns cannot drop rows under a scrolled-up reader.
          limit: pages.MAX_MESSAGES,
          replaceSnapshot: !snapshotSeenRef.current
        })
        if (applied.kind === 'ignored') {
          return
        }
        if (applied.kind === 'error') {
          setRead({
            client,
            identity,
            status: 'error',
            rowsUnconfirmed: holdsCachedRows && !snapshotSeenRef.current
          })
          setError(applied.error)
          return
        }
        if (frame.type === 'snapshot' && !applied.pending) {
          // Pending windows establish no transcript base; the next real snapshot must still replace.
          snapshotSeenRef.current = true
        }
        if (
          applied.windowReplaced ||
          (frame.type === 'snapshot' && beforeOffsetRef.current === null)
        ) {
          // Replacement/replay invalidates cursorless pages; cursor pages survive only while their captured window/cursor still match.
          supersede()
        }
        if (applied.windowReplaced) {
          // Keep the grown paging limit for overlapping replays; reset only for fresh windows.
          limitRef.current = INITIAL_LIMIT
          beforeOffsetRef.current = applied.beforeOffset ?? null
          setHasMore(applied.hasMore ?? applied.messages.length >= INITIAL_LIMIT)
        }
        // Snapshots and replacements restate the boundary; appends only advance it.
        if (frame.type === 'appended' ? frame.lifecycle !== undefined : !applied.pending) {
          setLifecycle({ identity, lifecycle: frame.lifecycle })
        }
        setMessages(applied.messages)
        if (!applied.windowReplaced && applied.hasMore != null) {
          setHasMore(applied.hasMore)
        }
        if (!applied.windowReplaced && applied.beforeOffset != null) {
          beforeOffsetRef.current = applied.beforeOffset
        }
        if (applied.cursorInvalidated) {
          // After trimming invalidates the cursor, growing-tail reads avoid gaps behind the retained window.
          supersede()
          beforeOffsetRef.current = null
        }
        setRead({ client, identity, status: applied.pending ? 'awaiting-transcript' : 'ready' })
      }
    )

    return () => {
      cancelled = true
      supersede()
      unsubscribe()
    }
  }, [
    client,
    connected,
    hasDestination,
    agent,
    codexProviderId,
    sessionId,
    transcriptPath,
    identity,
    readingStore,
    setList,
    supersede
  ])

  const loadEarlier = useCallback(() => {
    if (!client || !connected || !hasDestination || !sessionId || !hasMore) {
      return
    }
    loadOlderPages(async ({ timeoutMs, isCurrent }) => {
      const page = pages.nextPageWindow(limitRef.current, mergerRef.current.list.length)
      if (!page) {
        setHasMore(false)
        return 'end'
      }
      const beforeOffset = beforeOffsetRef.current
      const result = await pages.readMobileTranscriptPage(client, {
        agent,
        sessionId,
        codexProviderId,
        beforeOffset,
        ...page,
        transcriptPath,
        timeoutMs
      })
      if (!result) {
        return 'failed'
      }
      // Apply pages only to their captured window/cursor; otherwise retry from the new window.
      if (
        !isCurrent() ||
        identityRef.current !== identity ||
        beforeOffsetRef.current !== beforeOffset
      ) {
        return 'end'
      }
      limitRef.current = page.nextLimit
      const merged = pages.mergeMobileTranscriptPage(
        page,
        beforeOffset,
        result,
        mergerRef.current.list
      )
      beforeOffsetRef.current = merged.beforeOffset
      setList(merged.messages)
      setHasMore(merged.more)
      return merged.more ? 'drew' : 'end'
    })
  }, [
    client,
    connected,
    hasDestination,
    agent,
    codexProviderId,
    identity,
    sessionId,
    transcriptPath,
    hasMore,
    setList,
    loadOlderPages
  ])

  // Show the cached rows through any unsettled read: a reopen paints at once, and a disconnect or error can't blank the conversation.
  const held = settledReady ? undefined : cache.heldMobileNativeChatTranscript(identity)
  const visibleMessages = settledReady ? messages : (held?.messages ?? EMPTY_NATIVE_CHAT_TRANSCRIPT)

  return {
    // Withhold rows until they belong to this identity; passive reset otherwise exposes previous-tab history for one commit.
    messages: visibleMessages,
    status,
    // Rows left from an earlier visit or launch can't answer "is this ask still open?" until a read confirms them.
    transcriptLoading:
      status === 'loading' ||
      status === 'awaiting-transcript' ||
      settled?.rowsUnconfirmed === true ||
      held?.savedAt !== undefined,
    error,
    hasMore,
    loadingEarlier: olderPages === 'loading',
    olderPages,
    loadEarlier,
    transcriptLifecycle: lifecycle?.identity === identity ? lifecycle.lifecycle : undefined,
    savedAt: held?.savedAt ?? null
  }
}
