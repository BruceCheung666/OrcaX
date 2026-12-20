import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { normalize } from 'node:path'
import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import {
  LOCAL_READ_OPEN_FLAGS,
  readLocalFileBounded
} from '../../filesystem/local-file-io/local-regular-file-read'

// A managed rollout can contradict a binding, but a hook path can never establish one.
export function managedCodexTranscriptProvider(path: string | undefined): string | undefined {
  if (typeof path !== 'string' || !path) {
    return undefined
  }
  return /(?:^|\/)profiles\/[^/]+\/codex-providers\/([^/]+)\/(?:sessions|archived_sessions)(?:\/|$)/i
    .exec(normalize(path.trim()).replaceAll('\\', '/'))?.[1]
    ?.toLowerCase()
}

export async function providerEntry(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

export async function readProviderFile(path: string, limit: number): Promise<Buffer | null> {
  const entry = await providerEntry(path)
  if (!entry) {
    return null
  }
  if (!entry.isFile() || entry.nlink !== 1 || entry.size > limit) {
    throw new CodexProviderError('unsafeFile')
  }
  const file = await open(path, LOCAL_READ_OPEN_FLAGS | (constants.O_NOFOLLOW ?? 0))
  try {
    const opened = await file.stat()
    if (
      !opened.isFile() ||
      opened.nlink !== 1 ||
      entry.ino !== opened.ino ||
      entry.dev !== opened.dev
    ) {
      throw new CodexProviderError('fileChanged')
    }
    return await readLocalFileBounded(file, limit, opened.size)
  } finally {
    await file.close()
  }
}
