import { basename, dirname, join } from 'node:path'
import { isCodexProviderId } from '../../../shared/agent-accounts/codex/codex-providers'
import { codexProviderHome, providerEntry } from '../../codex/providers/codex-provider-paths'
import type { ResolveSessionFileOptions } from '../session-file-resolver'
import {
  isAcceptedHookTranscriptPath,
  resolveHookTranscriptPath
} from './codex-transcript-path-resolution'
import { findHostSessionFile } from './session-file-host-lookup'
import { SESSION_FILE_ID_LAYOUTS } from './session-file-id-layouts'
import { admitTranscriptPath } from './transcript-path-admission'

/** Host lookup and adoption must never consult another account, including for a plain twin of a compressed rollout. */
async function providerStoreExists(store: string): Promise<boolean> {
  const home = dirname(store)
  const id = basename(home)
  const leaf = basename(store)
  if (
    (leaf !== 'sessions' && leaf !== 'archived_sessions') ||
    !isCodexProviderId(id) ||
    store !== join(codexProviderHome(id), leaf)
  ) {
    return false
  }
  for (const path of [dirname(home), home, store]) {
    if (!(await providerEntry(path))?.isDirectory()) {
      return false
    }
  }
  return true
}

export async function codexProviderHistoryStores(id: string): Promise<string[]> {
  const home = codexProviderHome(id)
  const stores: string[] = []
  for (const name of ['sessions', 'archived_sessions']) {
    const store = join(home, name)
    if (await providerStoreExists(store)) {
      stores.push(store)
    }
  }
  return stores
}

async function inStore(store: string, path: string): Promise<string | null> {
  if (!isAcceptedHookTranscriptPath(path, true)) {
    return null
  }
  const admitted = await admitTranscriptPath(store, path)
  if (!admitted) {
    return null
  }
  const entry = await providerEntry(admitted.path)
  return entry?.isFile() && entry.nlink === 1 ? admitted.path : null
}

export async function admitCodexProviderTranscript(store: string, path: string) {
  return (await providerStoreExists(store)) ? inStore(store, path) : null
}

export async function findCodexProviderTranscript(
  store: string,
  sessionId: string,
  options: ResolveSessionFileOptions,
  signal?: AbortSignal
): Promise<string | null> {
  const id = sessionId.trim()
  if (!id || options.wslDistro || !(await providerStoreExists(store))) {
    return null
  }
  signal?.throwIfAborted()
  const includeCompressed = options.includeCompressedCodex === true
  const exact = options.filePath ?? options.transcriptPath?.trim()
  if (exact) {
    if (
      !isAcceptedHookTranscriptPath(exact, includeCompressed) ||
      !(await admitTranscriptPath(store, exact)) ||
      !SESSION_FILE_ID_LAYOUTS.codex.fileMatchesId(exact.replace(/\.zst$/i, ''), id)
    ) {
      return null
    }
    const path = await resolveHookTranscriptPath(
      exact,
      includeCompressed,
      (candidate) => inStore(store, candidate),
      signal
    )
    if (path || options.filePath) {
      return path ? inStore(store, path) : null
    }
  }
  const found = await findHostSessionFile('codex', store, id, {
    signal,
    strictErrors: options.strictErrors,
    assertCurrent: options.assertCurrent,
    includeCompressed
  })
  return found ? inStore(store, found) : null
}

export async function resolveCodexProviderTranscript(
  sessionId: string,
  options: ResolveSessionFileOptions,
  signal?: AbortSignal
) {
  const id = options.codexProviderId
  if (!isCodexProviderId(id)) {
    return null
  }
  const home = codexProviderHome(id)
  const found = await findCodexProviderTranscript(
    join(home, 'sessions'),
    sessionId,
    options,
    signal
  )
  const archived = join(home, 'archived_sessions')
  return !found && options.codexSessionsDirs?.includes(archived)
    ? findCodexProviderTranscript(archived, sessionId, options, signal)
    : found
}
