import {
  useAppStateViewActive,
  useAppViewExternalStore
} from '@/store/retained-views/app-state-view'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { agentDestinationKey } from '../../../../../shared/agent-launch/catalog/agent-destination'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '../session-ownership/structured-agent-session-owner'
import { getStructuredAgentSessionStatusFeed } from '../status/structured-agent-session-status-feed'
import { useShallow } from '@/store/shallow'
import { composerPickIsCurrent } from '@/components/native-chat/drafts/native-chat-composer-draft-selection'
import {
  readNativeChatComposerDraft,
  setNativeChatComposerTargetSelection,
  subscribeToNativeChatComposerDraft
} from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'

const noSubscription = (): (() => void) => () => {}

export function useStructuredChatTabDestination(
  tab: Pick<Tab, 'entityId' | 'worktreeId' | 'executionHostId'> | undefined
) {
  const owner = useAppStoreFields(workspaceOwnerKeys, (state) =>
    tab ? structuredAgentSessionOwnerForTab(state, tab) : null
  )
  const sessionId = tab?.entityId
  const viewActive = useAppStateViewActive()
  const feed = useMemo(() => {
    const target = structuredAgentSessionTargetForHost(owner)
    return target ? getStructuredAgentSessionStatusFeed(target) : null
  }, [owner])
  const watched = sessionId ? feed : null
  useEffect(() => (viewActive ? watched?.activate() : undefined), [viewActive, watched])
  const subscribeFeed = useCallback(
    (listener: () => void) =>
      watched && sessionId ? watched.subscribeSession(sessionId, listener) : noSubscription(),
    [watched, sessionId]
  )
  const readDestination = useShallow(() => {
    const summary = sessionId ? watched?.getSnapshot().get(sessionId) : undefined
    if (!summary) {
      return null
    }
    const preWork = summary.status === null
    const staged = preWork ? summary.stagedTargetSelection : null
    return {
      preWork,
      agent: summary.agent,
      codexProviderId: summary.codexProviderId,
      stagedAgent: staged?.agent,
      stagedCodexProviderId: staged?.codexProviderId
    }
  })
  const hostState = useAppViewExternalStore(
    subscribeFeed,
    () => readDestination(undefined),
    () => null
  )
  const scopeKey =
    sessionId && hostState?.preWork ? structuredAgentSessionDraftScopeKey(sessionId) : null
  const subscribeDraft = useCallback(
    (listener: () => void) =>
      scopeKey ? subscribeToNativeChatComposerDraft(scopeKey, listener) : noSubscription(),
    [scopeKey]
  )
  const draft = useAppViewExternalStore(
    subscribeDraft,
    () => (scopeKey ? readNativeChatComposerDraft(scopeKey).targetSelection : undefined),
    () => undefined
  )
  const draftSelection =
    draft &&
    hostState &&
    owner &&
    composerPickIsCurrent(draft, hostState.agent, hostState.codexProviderId, owner)
      ? draft
      : undefined
  const draftKey = draftSelection
    ? agentDestinationKey(draftSelection.agent, draftSelection.codexProviderId)
    : ''
  type DraftTargetSelection = typeof draftSelection
  const ownerSession = JSON.stringify([owner, sessionId])
  const [hostClear, setHostClear] = useState<{
    ownerSession: string
    lastHost: string
    lastHostDraft: DraftTargetSelection
    suppressedDraft: DraftTargetSelection
  }>({ ownerSession, lastHost: '', lastHostDraft: undefined, suppressedDraft: undefined })
  const currentHost = hostState?.stagedAgent
    ? agentDestinationKey(hostState.stagedAgent, hostState.stagedCodexProviderId)
    : ''
  const sameOwner = hostClear.ownerSession === ownerSession
  let nextLastHost = sameOwner ? hostClear.lastHost : ''
  let nextLastHostDraft = sameOwner ? hostClear.lastHostDraft : undefined
  let suppressedDraft = sameOwner ? hostClear.suppressedDraft : undefined
  if (currentHost) {
    nextLastHost = currentHost
    nextLastHostDraft = draftKey === currentHost ? draftSelection : undefined
    suppressedDraft = undefined
  } else if (nextLastHost) {
    suppressedDraft =
      draftSelection !== undefined &&
      draftSelection === nextLastHostDraft &&
      draftKey === nextLastHost
        ? draftSelection
        : undefined
    nextLastHost = ''
    nextLastHostDraft = undefined
  } else if (suppressedDraft !== undefined && draftSelection !== suppressedDraft) {
    suppressedDraft = undefined
  }
  if (
    !sameOwner ||
    hostClear.lastHost !== nextLastHost ||
    hostClear.lastHostDraft !== nextLastHostDraft ||
    hostClear.suppressedDraft !== suppressedDraft
  ) {
    setHostClear({
      ownerSession,
      lastHost: nextLastHost,
      lastHostDraft: nextLastHostDraft,
      suppressedDraft
    })
  }
  // Clear only the exact stale local draft pick that matched the cleared host selection so offscreen remounts cannot resurrect it without clobbering newer picks.
  useEffect(() => {
    if (
      scopeKey &&
      suppressedDraft !== undefined &&
      readNativeChatComposerDraft(scopeKey).targetSelection === suppressedDraft
    ) {
      setNativeChatComposerTargetSelection(scopeKey, undefined)
    }
  }, [scopeKey, suppressedDraft])
  if (hostState === null) {
    return null
  }
  const effectiveDraft = draftSelection === suppressedDraft ? undefined : draftSelection
  return {
    owner,
    stagedAgent: hostState.stagedAgent ?? effectiveDraft?.agent,
    codexProviderId: hostState.stagedAgent
      ? hostState.stagedCodexProviderId
      : effectiveDraft
        ? effectiveDraft.codexProviderId
        : hostState.codexProviderId
  }
}
