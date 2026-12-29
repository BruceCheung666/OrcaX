import { basename, dirname, join } from 'node:path'
import { codexPhysicalRolloutId } from '../../../codex/history/rollouts/codex-rollout-thread-id'
import {
  admitCodexProviderTranscript,
  codexProviderHistoryStores
} from '../../transcript-discovery/codex-provider-transcript'
import { forEachSessionFile } from '../../../ai-vault/discovery/session-scanner-discovery'
import { admitTranscriptPath } from '../../transcript-discovery/transcript-path-admission'

export async function codexHistorySources(
  filePath: string,
  roots?: readonly string[],
  codexProviderId?: string
) {
  const providerStores =
    codexProviderId === undefined ? undefined : await codexProviderHistoryStores(codexProviderId)
  async function admittedPath(store: string, path: string) {
    return providerStores
      ? admitCodexProviderTranscript(store, path)
      : (await admitTranscriptPath(store, path))?.path
  }
  let stores: string[] | undefined
  let selected = filePath
  const groups = providerStores
    ? [providerStores]
    : (roots ?? []).map((root) => {
        const name = basename(root)
        return name === 'sessions' || name === 'archived_sessions'
          ? [join(dirname(root), 'sessions'), join(dirname(root), 'archived_sessions')]
          : [root]
      })
  for (const candidates of groups) {
    for (const store of candidates) {
      const admitted = await admittedPath(store, filePath)
      if (admitted) {
        stores = candidates
        selected = admitted
        break
      }
    }
    if (stores) {
      break
    }
  }
  if ((providerStores || roots?.length) && !stores) {
    throw new Error('The conversation is outside its account storage.')
  }
  const paths = new Map<string, string>()
  let indexedStores = 0
  return { path: selected, resolve }

  async function resolve(id: string): Promise<string> {
    if (!stores) {
      throw new Error('The conversation history account is unavailable.')
    }
    const key = id.toLowerCase()
    while (!paths.has(key) && indexedStores < stores.length) {
      const indexed = new Map<string, string>()
      await forEachSessionFile(
        stores[indexedStores],
        'codex',
        [],
        { extensions: new Set(['.jsonl', '.zst']), strictErrors: true },
        (path) => {
          const physicalId = codexPhysicalRolloutId(path)
          if (!physicalId) {
            return
          }
          const previous = indexed.get(physicalId)
          // Prefer a plain file over its compressed sibling within this store.
          if (!previous || `${path}.zst` === previous) {
            indexed.set(physicalId, path)
          }
        }
      )
      for (const [physicalId, path] of indexed) {
        if (!paths.has(physicalId)) {
          paths.set(physicalId, path)
        }
      }
      indexedStores += 1
    }
    const found = paths.get(key)
    if (found) {
      for (const store of stores) {
        const admitted = await admittedPath(store, found)
        if (admitted) {
          return admitted
        }
      }
    }
    throw new Error('The conversation history source is unavailable.')
  }
}
