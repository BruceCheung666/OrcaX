import {
  INTERACTIVE_PICK_AGENTS,
  remembersInteractiveChatPicks
} from '#shared/native-chat/input/native-chat-session-options'
import {
  interactiveChatPicks,
  selectedClaudeAccount
} from '#shared/native-chat/input/session-options/native-chat-session-option-defaults'
import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentPickerDefaultSettings } from '#shared/agent-launch/picker/agent-launch-picker-defaults'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { useAppViewExternalStore } from '@/store/retained-views/app-state-view'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'

/**
 * Live picker entries for one (inventory key, open) generation. Catalog and seed reads land one
 * at a time for several seconds after the menu opens; holding them here instead of in the
 * owner's React state lets only the components that render entries re-render as they land.
 */
export type AgentPickerInventorySource = {
  getSnapshot: () => AgentPickerEntry[]
  subscribe: (listener: () => void) => () => void
}

type WritableAgentPickerInventorySource = AgentPickerInventorySource & {
  publish: (entries: readonly AgentPickerEntry[]) => void
}

export function createAgentPickerInventorySource(
  initial: AgentPickerEntry[]
): WritableAgentPickerInventorySource {
  let entries = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => entries,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    publish: (next) => {
      // Why: a read that changed nothing (e.g. an unavailable catalog) must not re-render the menu.
      if (next.length === entries.length && next.every((entry, i) => entry === entries[i])) {
        return
      }
      entries = [...next]
      for (const listener of listeners) {
        listener()
      }
    }
  }
}

export function useAgentPickerInventoryEntries(
  source: AgentPickerInventorySource
): AgentPickerEntry[] {
  const entries = useAppViewExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
  const t = useTranslate()
  const label = t('agents.thirdPartyCodex', 'Third-party Codex')
  return useMemo(
    () =>
      entries.map((entry) =>
        entry.agent === THIRD_PARTY_CODEX && entry.label !== label ? { ...entry, label } : entry
      ),
    [entries, label]
  )
}

export type AgentPickerAcquisitionObserver = {
  publish: (entries: AgentPickerEntry[]) => void
  selected: () => TuiAgent | undefined
}
export type AgentPickerAcquisitionReads = {
  settings?: () => Promise<AgentPickerEntry[] | undefined>
  catalog: (
    entry: AgentPickerEntry,
    waitForListing: boolean,
    signal: AbortSignal,
    /** The host lists this agent's models again before answering. */
    relist?: boolean,
    /** Model whose per-model efforts should be discovered on demand. */
    selectedModel?: string
  ) => Promise<AgentPickerEntry['catalog'] | undefined>
  /** The last settled answer, still good for this host and account. */
  saved?: (entry: AgentPickerEntry) => AgentPickerEntry['catalog'] | undefined
  refreshOnInvalidation?: (entry: AgentPickerEntry) => boolean
  subscribeInvalidation?: (listener: () => void) => () => void
  canDiscoverEfforts?: boolean
  support: (entry: AgentPickerEntry) => Promise<AgentPickerEntry['structured'] | undefined>
}

// Remote createSupport returns the interactive chat seed, even in a settings picker.
export function needsChatSupport(
  entry: AgentPickerEntry,
  seedSource: 'chat' | 'configured'
): boolean {
  return (
    entry.agent !== THIRD_PARTY_CODEX &&
    entry.surfaces.includes('chat') &&
    (!remembersInteractiveChatPicks(entry.agent) || seedSource === 'chat')
  )
}

export function pendingPickerEntry(
  entry: AgentPickerEntry,
  remote: boolean,
  seedSource: 'chat' | 'configured'
): AgentPickerEntry {
  if (!remote || entry.agent === THIRD_PARTY_CODEX) {
    return entry
  }
  return {
    ...entry,
    terminal: {},
    structured: {},
    arguments: undefined,
    defaultsPending: true,
    structuredDefaultsPending: needsChatSupport(entry, seedSource)
  }
}

export function pickerInventorySettings(
  settings: AgentPickerDefaultSettings | null | undefined,
  seedSource: 'configured' | 'chat'
) {
  return (
    settings && {
      codexProviders: settings.codexProviders,
      defaultCodexProviderId: settings.defaultCodexProviderId,
      agentDefaultArgs: settings.agentDefaultArgs,
      agentLaunchChoices: settings.agentLaunchChoices,
      agentPermissionDefault: settings.agentPermissionDefault,
      agentPermissionOverrides: settings.agentPermissionOverrides,
      claudeAccount: selectedClaudeAccount(settings),
      chat:
        seedSource === 'chat' &&
        INTERACTIVE_PICK_AGENTS.map((agent) => interactiveChatPicks(settings, agent)),
      nativeChatPermissionMode: settings.nativeChatPermissionMode
    }
  )
}
