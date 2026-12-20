import { validAiVaultProviderBinding } from '../../../../../../shared/ai-vault/contracts/ai-vault-provider-binding'
import {
  aiVaultHistoryAgents,
  type AiVaultAgent
} from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import {
  normalizeTerminalSessionName,
  terminalSessionNameKey,
  parseTerminalSessionNames,
  type TerminalSessionNameEntry
} from './terminal-session-name-entry'
export {
  normalizeTerminalSessionName,
  terminalSessionNameKey,
  type TerminalSessionNameEntry
} from './terminal-session-name-entry'

/**
 * Names the user gave terminal tabs, remembered per agent session so Session History keeps them
 * after the tab closes and a resume can name its new tab. Kept on this client only.
 */
export const TERMINAL_SESSION_NAMES_STORAGE_KEY = 'orca.aiVault.terminalSessionNames.v1'
export const TERMINAL_SESSION_NAMES_MAX_ENTRIES = 500
type Entries = Map<string, TerminalSessionNameEntry>

let entries: Entries | null = null
const listeners = new Set<() => void>()

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Valid entries survive a partly corrupt or foreign blob; anything unreadable is an empty map. */
function readStored(): Entries {
  const next: Entries = new Map()
  let raw: string | null = null
  try {
    raw = storage()?.getItem(TERMINAL_SESSION_NAMES_STORAGE_KEY) ?? null
  } catch {
    return next
  }
  return parseTerminalSessionNames(raw)
}

type Mutation =
  /** `keepNamedAt`: a handoff of the same name to another tab keeps when storage says it was named. */
  | { key: string; entry: TerminalSessionNameEntry; keepNamedAt?: true }
  | { key: string; forgetOwnedBy: string }

const lastUsedAt = (entry: TerminalSessionNameEntry) => entry.usedAt ?? entry.savedAt

// Changes storage refused (quota, a disabled store). Each write re-applies them to what it reads,
// so a refused clear is not undone by the next successful write; dropped once one lands.
let unsaved: Mutation[] = []

/** Applies mutations to `current`; `resolved` (when given) receives each as it was decided, with
 *  the naming time a handoff kept, so a refused one replays as decided rather than as asked. */
function applyMutations(
  current: Entries,
  mutations: readonly Mutation[],
  replay = false,
  resolved?: Mutation[]
): boolean {
  let changed = false
  for (const mutation of mutations) {
    resolved?.push(mutation)
    if ('entry' in mutation) {
      const stored = current.get(mutation.key)
      // A refused save replayed later must not undo a newer one another window made: a different
      // name is newer if it was named later; the same name moved to another tab, if moved later.
      if (
        replay &&
        stored &&
        (stored.title === mutation.entry.title
          ? lastUsedAt(stored) > lastUsedAt(mutation.entry)
          : stored.savedAt > mutation.entry.savedAt)
      ) {
        // Declined, so a refused write must not keep it to replay later.
        resolved?.pop()
        continue
      }
      if (
        stored?.title !== mutation.entry.title ||
        stored.tabId !== mutation.entry.tabId ||
        stored.agent !== mutation.entry.agent
      ) {
        // Decided against what storage holds now, not this window's possibly stale copy.
        const savedAt =
          mutation.keepNamedAt && stored?.title === mutation.entry.title
            ? stored.savedAt
            : mutation.entry.savedAt
        const entry = { ...mutation.entry, savedAt }
        current.set(mutation.key, entry)
        // Keeps a handoff's intent, so a commit against newer storage keeps the time stored then.
        resolved?.splice(-1, 1, { ...mutation, entry })
        changed = true
      } else {
        // Storage already holds it: nothing to hold or retry, as an unbatched save would not.
        resolved?.pop()
      }
    } else if (current.get(mutation.key)?.tabId === mutation.forgetOwnedBy) {
      // Only while the expected tab still owns it: another window may have moved the name since.
      current.delete(mutation.key)
      changed = true
    }
  }
  return changed
}

/** What storage holds, with this window's refused changes still applied over it. */
function readCurrent(): Entries {
  const current = readStored()
  applyMutations(current, unsaved, true)
  return current
}

function loaded(): Entries {
  entries ??= readCurrent()
  return entries
}

function notify(): void {
  for (const listener of listeners) {
    listener()
  }
}

/** Re-read before writing so another window's saves and forgets are kept; apply only these changes.
 *  `held`: the changes were made earlier, so a name another window saved since then stands. */
function commit(mutations: readonly Mutation[], held = false): void {
  const current = readCurrent()
  const resolved: Mutation[] = []
  if (!applyMutations(current, mutations, held, resolved)) {
    entries = current
    return
  }
  if (current.size > TERMINAL_SESSION_NAMES_MAX_ENTRIES) {
    const oldestFirst = [...current.entries()].sort((a, b) => lastUsedAt(a[1]) - lastUsedAt(b[1]))
    for (const [key] of oldestFirst.slice(0, current.size - TERMINAL_SESSION_NAMES_MAX_ENTRIES)) {
      current.delete(key)
    }
  }
  entries = current
  try {
    storage()?.setItem(
      TERMINAL_SESSION_NAMES_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(current))
    )
    unsaved = []
  } catch {
    // Quota or a disabled store: keep the changes for the next write to try again.
    unsaved = [...unsaved, ...resolved].slice(-TERMINAL_SESSION_NAMES_MAX_ENTRIES)
  }
  notify()
}

// Changes held while a batch runs: a pass that names a whole restored fleet rewrites the stored
// blob once instead of once per name, reading it at its first change and again to commit.
let batched: Mutation[] | null = null

function record(mutations: readonly Mutation[]): void {
  if (!batched) {
    commit(mutations)
    return
  }
  if (batched.length === 0) {
    // The first change reads storage as a write would, so checks after it see other windows' names.
    entries = readCurrent()
  }
  // Later reads in the batch see these, as they would after a write. Hold them as decided, so a
  // handoff commits with the naming time it kept, not as a newer name.
  const resolved: Mutation[] = []
  applyMutations(loaded(), mutations, false, resolved)
  batched.push(...resolved)
}

/** Runs `run` with every save and forget it makes written to storage together when it ends. */
export function batchTerminalSessionNameWrites<T>(run: () => T): T {
  if (batched) {
    return run()
  }
  batched = []
  try {
    return run()
  } finally {
    const mutations = batched
    batched = null
    if (mutations.length > 0) {
      commit(mutations, true)
    }
  }
}

export function getTerminalSessionNameEntry(
  executionHostId: string,
  sessionId: string,
  codexProviderId?: string
): TerminalSessionNameEntry | undefined {
  return loaded().get(terminalSessionNameKey(executionHostId, sessionId, codexProviderId))
}

/** The saved name for a Session History row; agent-checked since OpenCode rows list as `opencode2`. */
export function getSavedTerminalSessionName(
  executionHostId: string,
  agent: AiVaultAgent,
  sessionId: string,
  codexProviderId?: string
): string | null {
  const entry = getTerminalSessionNameEntry(executionHostId, sessionId, codexProviderId)
  return entry && aiVaultHistoryAgents(entry.agent).includes(agent) ? entry.title : null
}

/** Every saved name under its `terminalSessionNameKey`. */
export function terminalSessionNameEntries(): ReadonlyMap<string, TerminalSessionNameEntry> {
  return loaded()
}

export function saveTerminalSessionName(args: {
  executionHostId: string
  sessionId: string
  agent: AiVaultAgent
  codexProviderId?: string
  tabId: string
  title: string
}): void {
  const title = normalizeTerminalSessionName(args.title)
  if (
    !title ||
    !args.executionHostId ||
    !args.sessionId ||
    !args.tabId ||
    !validAiVaultProviderBinding(args.agent, args.codexProviderId)
  ) {
    return
  }
  const key = terminalSessionNameKey(args.executionHostId, args.sessionId, args.codexProviderId)
  const existing = loaded().get(key)
  if (existing?.title === title && existing.tabId === args.tabId && existing.agent === args.agent) {
    return
  }
  // Handing the same name to another tab is not a newer name: keep when it was named.
  const now = Date.now()
  record([
    {
      key,
      entry: {
        title,
        agent: args.agent,
        ...(args.codexProviderId ? { codexProviderId: args.codexProviderId } : {}),
        tabId: args.tabId,
        savedAt: now,
        usedAt: now
      },
      keepNamedAt: true
    }
  ])
}

export type TerminalSessionNameForget = { key: string; ownerTabId: string }

/** Forget names still owned by the expected tab; another window may have moved one since. */
export function forgetTerminalSessionNames(names: Iterable<TerminalSessionNameForget>): void {
  const wanted = [...names].filter(({ key, ownerTabId }) => loaded().get(key)?.tabId === ownerTabId)
  if (wanted.length === 0) {
    return
  }
  record(wanted.map(({ key, ownerTabId }) => ({ key, forgetOwnedBy: ownerTabId })))
}

/** Every name this tab owns. */
export function terminalSessionNamesOwnedBy(tabId: string): TerminalSessionNameForget[] {
  const names: TerminalSessionNameForget[] = []
  for (const [key, entry] of loaded()) {
    if (entry.tabId === tabId) {
      names.push({ key, ownerTabId: tabId })
    }
  }
  return names
}

export function hasTerminalSessionNames(): boolean {
  return loaded().size > 0
}

function onStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== TERMINAL_SESSION_NAMES_STORAGE_KEY) {
    return
  }
  entries = readCurrent()
  notify()
}

export function subscribeTerminalSessionNames(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1 && typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
    // Another window may have written before anything here listened.
    entries = readCurrent()
    // An open batch's changes are not in storage yet; its later reads still see them.
    if (batched) {
      applyMutations(entries, batched)
    }
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
  }
}
