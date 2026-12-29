import { useCallback, useRef } from 'react'
import { useWorkspaceExecutionHost } from '../../../../navigation/workspace-execution-host'
import { confirmsMirroredTabSelection } from '../../../tabs/session-tab-snapshot-gate'
import type { MobileSessionTab, SessionTabsResult } from '../../../tabs/mobile-session-tabs'
import { recordMobileNativeChatTabSessions } from './mobile-native-chat-draft-persistence'
import { pruneMobileNativeChatTabDrafts } from './mobile-native-chat-draft-store'
import {
  trackPhoneOwnedDraftTabs,
  type DraftTabOwnership
} from './mobile-native-chat-draft-tab-ownership'

export function useMobileSessionDraftRetention(hostId: string, worktreeId: string) {
  const executionHost = useWorkspaceExecutionHost()
  const ownership = useRef<DraftTabOwnership | null>(null)
  return useCallback(
    (
      result: SessionTabsResult,
      currentTabs: readonly MobileSessionTab[],
      nextTabs: readonly MobileSessionTab[],
      selection: (string | null)[]
    ) => {
      recordMobileNativeChatTabSessions(
        hostId,
        worktreeId,
        [...currentTabs, ...result.tabs],
        executionHost
      )
      const phoneOwned = trackPhoneOwnedDraftTabs(
        ownership,
        JSON.stringify([hostId, executionHost, worktreeId]),
        result.tabs,
        currentTabs
      )
      if (
        result.tabs.length > 0 &&
        confirmsMirroredTabSelection(result.publicationEpoch) &&
        !result.clientHostedPagesUnreconciled &&
        !result.agentSessionsUnverifiable
      ) {
        pruneMobileNativeChatTabDrafts(
          hostId,
          worktreeId,
          result.tabs,
          [
            ...nextTabs.map((tab) => tab.id),
            ...phoneOwned,
            ...selection.filter((id): id is string => id !== null)
          ],
          executionHost
        )
      }
    },
    [hostId, worktreeId, executionHost]
  )
}
