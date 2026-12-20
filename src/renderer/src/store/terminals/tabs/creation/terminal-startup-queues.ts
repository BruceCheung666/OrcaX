import { pinnedCodexProviderId } from '../../../../../../shared/agent-launch/startup/codex-provider-destination'
import { replaceRecordEntries } from '@/store/record-transitions/keyed-record-transitions'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import type { TerminalSlice, TerminalStoreGet, TerminalStoreSet } from '../../terminal-state'

type TabStartupCommand = TerminalSlice['pendingStartupByTabId'][string]

type TabDestination = Pick<TabStartupCommand, 'launchAgent' | 'codexProviderId'>

export function tabStartupProvider(
  startup?: TabStartupCommand,
  tab?: TabDestination
): TabDestination {
  const intent = startup?.agentLaunch?.launch
  const ids = [
    tab?.codexProviderId,
    startup?.codexProviderId,
    startup?.launchConfig?.codexProviderId,
    startup?.freshAgentLaunch?.codexProviderId,
    intent?.codexProviderId
  ]
  if (ids.every((id) => id === undefined)) {
    return {}
  }
  const agent =
    tab?.launchAgent ?? startup?.launchAgent ?? intent?.agent ?? startup?.initialAgentStatus?.agent
  const codexProviderId = pinnedCodexProviderId(agent, ids[0], ...ids.slice(1))
  for (const candidate of [startup?.launchAgent, intent?.agent]) {
    if (candidate) {
      pinnedCodexProviderId(candidate, codexProviderId)
    }
  }
  return { launchAgent: 'codex-third-party', codexProviderId }
}

export function normalizeTabStartupCommand(
  startup: TabStartupCommand,
  tab?: TabDestination
): TabStartupCommand {
  // Why: launchToken is only meaningful for tracked launch-config reuse; plain startup commands must not mint a synthetic token.
  const launchToken = startup.launchConfig
    ? (startup.launchToken ?? createBrowserUuid())
    : undefined
  return {
    ...startup,
    ...tabStartupProvider(startup, tab),
    ...(launchToken ? { launchToken } : {})
  }
}

export function createTerminalStartupQueueActions(
  set: TerminalStoreSet,
  get: TerminalStoreGet
): Pick<
  TerminalSlice,
  | 'queueTabStartupCommand'
  | 'queueTabInitialCwd'
  | 'consumeTabInitialCwd'
  | 'consumeTabStartupCommand'
  | 'queueTabIssueCommandSplit'
  | 'consumeTabIssueCommandSplit'
  | 'consumePendingSnapshot'
  | 'consumePendingColdRestore'
> {
  return {
    queueTabStartupCommand: (tabId, startup) => {
      const normalized = normalizeTabStartupCommand(startup)
      set((s) => ({
        pendingStartupByTabId: replaceRecordEntries(s.pendingStartupByTabId, [[tabId, normalized]])
      }))
    },
    queueTabInitialCwd: (tabId, cwd) => {
      set((s) => ({
        pendingInitialCwdByTabId: {
          ...s.pendingInitialCwdByTabId,
          [tabId]: cwd
        }
      }))
    },
    consumeTabInitialCwd: (tabId) => {
      const pending = get().pendingInitialCwdByTabId[tabId]
      if (!pending) {
        return null
      }
      set((s) => {
        const next = { ...s.pendingInitialCwdByTabId }
        delete next[tabId]
        return { pendingInitialCwdByTabId: next }
      })
      return pending
    },
    consumeTabStartupCommand: (tabId, expected) => {
      const pending = get().pendingStartupByTabId[tabId]
      // Why identity, not equality: the one-shot settle must only spend the exact captured
      // startup; a newer queued command for the same tab is someone else's to consume.
      if (!pending || (expected && pending !== expected)) {
        return null
      }
      set((s) => {
        if (s.pendingStartupByTabId[tabId] !== pending) {
          return s
        }
        return {
          pendingStartupByTabId: replaceRecordEntries<TabStartupCommand>(s.pendingStartupByTabId, [
            [tabId, null]
          ])
        }
      })
      return pending
    },
    queueTabIssueCommandSplit: (tabId, issueCommand) => {
      set((s) => ({
        pendingIssueCommandSplitByTabId: {
          ...s.pendingIssueCommandSplitByTabId,
          [tabId]: issueCommand
        }
      }))
    },
    consumeTabIssueCommandSplit: (tabId) => {
      const pending = get().pendingIssueCommandSplitByTabId[tabId]
      if (!pending) {
        return null
      }
      set((s) => {
        const next = { ...s.pendingIssueCommandSplitByTabId }
        delete next[tabId]
        return { pendingIssueCommandSplitByTabId: next }
      })
      return pending
    },
    consumePendingSnapshot: (ptyId) => {
      const snapshot = get().pendingSnapshotByPtyId[ptyId]
      if (!snapshot) {
        return null
      }
      set((s) => {
        const next = { ...s.pendingSnapshotByPtyId }
        delete next[ptyId]
        return { pendingSnapshotByPtyId: next }
      })
      return snapshot
    },
    consumePendingColdRestore: (ptyId) => {
      const data = get().pendingColdRestoreByPtyId[ptyId]
      if (!data) {
        return null
      }
      set((s) => {
        const next = { ...s.pendingColdRestoreByPtyId }
        delete next[ptyId]
        return { pendingColdRestoreByPtyId: next }
      })
      return data
    }
  }
}
