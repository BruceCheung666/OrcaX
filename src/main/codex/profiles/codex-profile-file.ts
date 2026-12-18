import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import type {
  CodexProfileDirectoryReason,
  CodexProfileToolProblem
} from '../../../shared/agent-accounts/codex/codex-profile-tools'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import {
  LOCAL_READ_OPEN_FLAGS,
  readLocalFileBounded
} from '../../filesystem/local-file-io/local-regular-file-read'

export class CodexDirectoryError extends Error {
  constructor(
    readonly problem: CodexProfileToolProblem,
    readonly directoryReason?: CodexProfileDirectoryReason
  ) {
    super('Cannot use this Codex directory.')
  }
}

export async function readCodexProfileFile(path: string, limit: number): Promise<string | null> {
  const stat = await lstat(path).catch((error: unknown) => {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  })
  if (!stat) {
    return null
  }
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) {
    throw new CodexDirectoryError('directory')
  }
  const handle = await open(path, LOCAL_READ_OPEN_FLAGS | (constants.O_NOFOLLOW ?? 0))
  try {
    const current = await handle.stat()
    if (
      !current.isFile() ||
      current.ino !== stat.ino ||
      current.dev !== stat.dev ||
      current.nlink !== 1 ||
      current.size > limit
    ) {
      throw new CodexDirectoryError('directory')
    }
    return (await readLocalFileBounded(handle, limit, current.size)).toString('utf8')
  } finally {
    await handle.close()
  }
}
