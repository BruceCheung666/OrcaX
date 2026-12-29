import { useAppStoreFieldsWhen } from '@/store/use-app-store-keys'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import {
  useAppStateViewActive,
  useAppViewExternalStore
} from '@/store/retained-views/app-state-view'
import { useCallback, useEffect, useMemo } from 'react'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { isAgentSessionConversationName } from '../../../../../shared/agent-session/conversation-naming/agent-session-conversation-name'
import type {
  AgentSessionNamingError,
  AgentSessionConversationName
} from '../../../../../shared/agent-session/agent-session-wire'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '../session-ownership/structured-agent-session-owner'
import {
  getStructuredAgentSessionStatusFeed,
  type StructuredAgentSessionStatusFeedOwner
} from '../status/structured-agent-session-status-feed'
import { agentSessionShownName } from '../../../../../shared/agent-session/conversation-naming/agent-session-fork-name'
import {
  structuredChatForkSourceId,
  structuredChatForkSourceSavedName,
  structuredChatNameReadsSource
} from './structured-chat-shown-name'
import {
  defaultAgentChatLabel,
  resolvePreWorkChatTabPresentation
} from '#shared/agent-session/conversation-naming/agent-session-chat-label'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import { useHostCodexProviderNames } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { useStructuredChatTabDestination } from './use-structured-chat-tab-destination'
import { subscribeToNothing } from '#shared/collections/subscribe-to-nothing'

type StructuredChatNaming = Readonly<{
  /** The shown name: an older fork's appended " fork" is dropped, as its mark replaces it. */
  name: string | null
  /** The chat this one was forked from; null when it is not a fork or its host predates the mark. */
  forkSourceId: string | null
  /** True when the host's saved name came from an explicit user rename. */
  userNamed: boolean
}>

/** The chat's shown name and fork mark. Reads its source only for an older fork's title, so a plain
 *  chat or new fork holds one session subscription, as the name alone did. */
export function useStructuredChatNaming(
  executionHostId: string | null | undefined,
  sessionId: string | null | undefined
): StructuredChatNaming {
  return useStructuredChatNameRecord(executionHostId, sessionId).chatNaming
}

function useStructuredChatNameRecord(
  executionHostId: string | null | undefined,
  sessionId: string | null | undefined
) {
  const note = useStructuredSessionSummaryField(executionHostId, sessionId, (summary) => summary)
  const sourceId = structuredChatNameReadsSource(note ?? undefined)
  const sourceSavedName = useStructuredSessionSummaryField(
    executionHostId,
    sourceId,
    (_summary, feed) => (note ? (structuredChatForkSourceSavedName(feed, note) ?? null) : null)
  )
  const chatNaming = useMemo(() => {
    // Unchecked wire data from a paired host: drop a name no record store would hold.
    const shown = note ? agentSessionShownName(note, sourceSavedName ?? undefined) : null
    return {
      name: isAgentSessionConversationName(shown) ? shown : null,
      forkSourceId: structuredChatForkSourceId(note ?? undefined),
      userNamed: note?.conversationNameSource === 'user'
    }
  }, [note, sourceSavedName])
  return { chatNaming, note }
}

const NAMING_ERROR_MESSAGE_LIMIT = 1024

function namingError(summary: AgentSessionConversationName | null): AgentSessionNamingError | null {
  const error = summary?.namingError
  // Unchecked wire data: keep the published object itself so the snapshot stays stable.
  return typeof error?.message === 'string' &&
    error.message.length > 0 &&
    error.message.length <= NAMING_ERROR_MESSAGE_LIMIT &&
    typeof error.failedAt === 'number'
    ? error
    : null
}

function useStructuredSessionSummaryField<T>(
  executionHostId: string | null | undefined,
  sessionId: string | null | undefined,
  read: (
    summary: AgentSessionConversationName | undefined,
    feed: StructuredAgentSessionStatusFeedOwner
  ) => T | null | undefined
): T | null {
  const viewActive = useAppStateViewActive()
  const feed = useMemo(() => {
    const target = structuredAgentSessionTargetForHost(executionHostId)
    return target ? getStructuredAgentSessionStatusFeed(target) : null
  }, [executionHostId])
  const watched = sessionId ? feed : null
  useEffect(() => (viewActive ? watched?.activate() : undefined), [viewActive, watched])
  const subscribe = useCallback(
    (listener: () => void) =>
      watched && sessionId ? watched.subscribeSession(sessionId, listener) : subscribeToNothing(),
    [watched, sessionId]
  )
  return useAppViewExternalStore(
    subscribe,
    () =>
      watched && sessionId
        ? (read(watched.getNamingSnapshot().get(sessionId), watched) ?? null)
        : null,
    () => null
  )
}

/** A null owner means the strip already checked. Only undefined leaves an unstamped tab to resolve its own workspace. */
export function useChatTabOwner(
  tab: Pick<Tab, 'worktreeId' | 'executionHostId'> | undefined,
  legacyOwner?: string | null
) {
  return useAppStoreFieldsWhen(
    tab !== undefined && tab.executionHostId == null && legacyOwner === undefined,
    workspaceOwnerKeys,
    (state) => (tab ? structuredAgentSessionOwnerForTab(state, tab) : null),
    tab?.executionHostId ?? legacyOwner ?? null
  )
}

/** The open tab's shown name and fork mark, from the host recorded on that tab. */
export function useStructuredChatTabNaming(
  tab: Pick<Tab, 'entityId' | 'worktreeId' | 'executionHostId'> | undefined
): StructuredChatNaming {
  const owner = useChatTabOwner(tab)
  return useStructuredChatNaming(owner, tab?.entityId)
}

export type StructuredChatTabNamingFailure = {
  sessionId: string
  executionHostId: string | null
  error: AgentSessionNamingError
}

/** Read one owner and one naming record for the label, hover card and staged agent. */
export function useStructuredChatTabPresentation(
  tab:
    | Pick<Tab, 'entityId' | 'worktreeId' | 'executionHostId' | 'agentSessionAgent' | 'customLabel'>
    | undefined,
  tabLabel: string,
  isBotChat: boolean,
  homeTitle: string | undefined,
  legacyOwner?: string | null
) {
  const owner = useChatTabOwner(tab, legacyOwner)
  const sessionId = tab?.entityId
  const { chatNaming, note } = useStructuredChatNameRecord(owner, sessionId)
  const error = namingError(note)
  const namingFailure = useMemo(
    () => (error && sessionId ? { sessionId, executionHostId: owner, error } : null),
    [error, owner, sessionId]
  )
  const conversationName = homeTitle ?? chatNaming.name
  const destination = useStructuredChatTabDestination(owner, isBotChat ? undefined : sessionId)
  const providerId = destination?.codexProviderId
  const providerNames = useHostCodexProviderNames(providerId ? owner : null)
  const preWorkStagedAgent = destination?.stagedAgent ?? null
  const preWork = tab
    ? resolvePreWorkChatTabPresentation({
        // The host's record follows a harness switch; the saved tab keeps the agent it opened with.
        baseAgent: note?.agent ?? tab.agentSessionAgent,
        preWorkStagedAgent,
        tabLabel,
        conversationName,
        customLabel: tab.customLabel,
        userNamed: chatNaming.userNamed,
        isBotChat
      })
    : null
  if (
    providerId &&
    preWork?.agent === THIRD_PARTY_CODEX &&
    !conversationName &&
    !tab?.customLabel &&
    !chatNaming.userNamed &&
    preWork.label === defaultAgentChatLabel(preWork.agent)
  ) {
    preWork.label = `${preWork.label} · ${providerNames?.get(providerId) ?? providerId}`
  }
  return { chatNaming, conversationName, namingFailure, preWork }
}
