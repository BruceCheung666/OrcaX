import { createHash } from 'node:crypto'
import { lstat, mkdir, readdir, realpath, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { isLinkedCodexProfileId } from '../../../shared/agent-accounts/codex/codex-profiles'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { mapWithConcurrency } from '../../../shared/concurrency/map-with-concurrency'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { CodexDirectoryError, readCodexProfileFile } from './codex-profile-file'

const LINK_FOLDER = 'codex-profile-links'

type DirectoryIdentity = { path: string; identity: string }

function comparable(path: string): string {
  const normalized = normalize(path)
  return process.platform === 'win32' || process.platform === 'darwin'
    ? normalized.normalize('NFC').toLowerCase()
    : normalized
}

// UUIDv8 separates linked directories from managed UUIDv4 homes, including after unlink.
export function linkedCodexId(path: string): string {
  const bytes = createHash('sha256')
    .update(`orcax-codex-home\0${comparable(path)}`)
    .digest()
  bytes[6] = (bytes[6]! & 15) | 128
  bytes[8] = (bytes[8]! & 63) | 128
  const hash = bytes.subarray(0, 16).toString('hex')
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    hash.slice(12, 16),
    hash.slice(16, 20),
    hash.slice(20)
  ].join('-')
}

function linkFile(id: string, userData: string): string {
  if (!isLinkedCodexProfileId(id)) {
    throw new Error('Invalid Codex directory ID.')
  }
  return join(userData, LINK_FOLDER, `${id}.json`)
}

// Only routing uses the index. A launch always reopens the binding and verifies the directory.
const reservations = new Map<string, Map<string, string | null> | null>()

function directoryIndex(userData: string): Map<string, string | null> {
  const index = reservations.get(userData)
  if (index === null) {
    throw new Error('Codex directory registry unavailable.')
  }
  if (index) {
    return index
  }
  const empty = new Map<string, string | null>()
  reservations.set(userData, empty)
  return empty
}

export async function loadCodexLinkReservations(userData: string): Promise<void> {
  const folder = join(userData, LINK_FOLDER)
  const index = new Map<string, string | null>()
  try {
    if (!(await lstat(folder)).isDirectory()) {
      throw new Error('Unsafe Codex directory registry.')
    }
    await mapWithConcurrency(await readdir(folder), 8, async (name) => {
      const id = name.slice(0, -5)
      if (!name.endsWith('.json') || !isLinkedCodexProfileId(id)) {
        return
      }
      // A damaged reservation must still keep an old transcript out of the official account.
      const link = await readCodexLink(id, userData).catch(() => null)
      index.set(id, link?.path ?? null)
    })
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      reservations.set(userData, null)
      return
    }
  }
  reservations.set(userData, index)
}

export function linkedCodexIdForHome(path: string): string | undefined {
  if (!isAbsolute(path) || !hasAppEnvironment()) {
    return undefined
  }
  const id = linkedCodexId(path)
  return directoryIndex(getProfileUserDataPath()).has(id) ? id : undefined
}

export function reservedCodexHome(id: string, userData: string): string {
  const home = directoryIndex(userData).get(id)
  if (!home) {
    throw new Error('Codex directory binding unavailable.')
  }
  return home
}

export async function readCodexLink(
  id: string,
  userData = getProfileUserDataPath()
): Promise<DirectoryIdentity> {
  try {
    const file = linkFile(id, userData)
    if (!(await lstat(dirname(file))).isDirectory()) {
      throw new Error('Invalid Codex directory binding.')
    }
    const raw = await readCodexProfileFile(file, 32768)
    const link: unknown = raw && JSON.parse(raw)
    if (
      link &&
      typeof link === 'object' &&
      'path' in link &&
      typeof link.path === 'string' &&
      isAbsolute(link.path) &&
      linkedCodexId(link.path) === id &&
      'identity' in link &&
      typeof link.identity === 'string'
    ) {
      return { path: link.path, identity: link.identity }
    }
  } catch {
    // Never forward a filesystem error with a private host path.
  }
  throw new Error('Codex directory binding unavailable.')
}

export function directoryOverlaps(a: string, b: string): boolean {
  const within = (parent: string, child: string) => {
    const rel = relative(comparable(parent), comparable(child))
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`)
  }
  return within(a, b) || within(b, a)
}

export function expandedCodexPath(input: string): string {
  const path = /^~[\\/]/.test(input) ? join(homedir(), input.slice(2)) : input
  if (
    !isAbsolute(path) ||
    input.length > 4096 ||
    /[\p{Cc}\p{Cf}]/u.test(input) ||
    input.split(/[\\/]/).includes('..') ||
    (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(path) || path.slice(2).includes(':')))
  ) {
    throw new Error('Invalid Codex directory.')
  }
  return normalize(path).replace(/[\\/]$/, '')
}

function rethrowDirectoryError(error: unknown): never {
  if (isDefinitiveAbsence(error)) {
    throw new CodexDirectoryError('directory', 'missing')
  }
  throw error
}

export async function assertIndependentCodexPath(
  path: string,
  otherAccounts: readonly string[] = [],
  userData = getProfileUserDataPath()
): Promise<void> {
  const defaultHome = join(homedir(), '.codex')
  if (comparable(path) === comparable(defaultHome)) {
    throw new CodexDirectoryError('directory', 'defaultHome')
  }
  const parent = dirname(path)
  if (!isAbsolute(path) || parent === path) {
    throw new CodexDirectoryError('directory')
  }
  if (comparable(await realpath(parent).catch(rethrowDirectoryError)) !== comparable(parent)) {
    throw new CodexDirectoryError('directory', 'symlink')
  }
  const reserved = new Set([
    defaultHome,
    process.env.CODEX_HOME,
    process.env.ORCA_CODEX_HOME,
    userData,
    ...otherAccounts
  ])
  for (const root of reserved) {
    if (!root || !isAbsolute(root)) {
      continue
    }
    if (directoryOverlaps(root, path)) {
      throw new CodexDirectoryError('directory', 'reserved')
    }
    const actual = await realpath(root).catch((error: unknown) => {
      if (isDefinitiveAbsence(error)) {
        return undefined
      }
      throw error
    })
    if (actual && directoryOverlaps(actual, path)) {
      throw new CodexDirectoryError('directory', 'reserved')
    }
  }
}

export async function codexDirectoryIdentity(path: string): Promise<DirectoryIdentity> {
  const stat = await lstat(path, { bigint: true }).catch(rethrowDirectoryError)
  if (stat.isSymbolicLink()) {
    throw new CodexDirectoryError('directory', 'symlink')
  }
  if (!stat.isDirectory()) {
    throw new CodexDirectoryError('directory', 'missing')
  }
  const canonical = await realpath(path).catch(rethrowDirectoryError)
  if (comparable(canonical) !== comparable(path)) {
    throw new CodexDirectoryError('directory', 'symlink')
  }
  if (process.platform !== 'win32') {
    if (process.getuid && stat.uid !== BigInt(process.getuid())) {
      throw new CodexDirectoryError('directory', 'owner')
    }
    if ((stat.mode & 0o022n) !== 0n) {
      throw new CodexDirectoryError('directory', 'writable')
    }
  }
  return { path: canonical, identity: [stat.dev, stat.ino, stat.birthtimeNs].join(':') }
}

export async function checkLinkedCodexPath(
  id: string,
  userData = getProfileUserDataPath()
): Promise<string> {
  const link = await readCodexLink(id, userData)
  await assertIndependentCodexPath(link.path, [], userData)
  const current = await codexDirectoryIdentity(link.path)
  const index = directoryIndex(userData)
  const reserved = index.get(id)
  if (
    link.identity !== current.identity ||
    current.path !== link.path ||
    (reserved && reserved !== current.path)
  ) {
    throw new Error('Codex directory was replaced.')
  }
  index.set(id, current.path)
  return link.path
}

// Keep the host-local path reservation after unlink so an old transcript cannot become an official one.
export async function reserveCodexLink(
  link: DirectoryIdentity,
  userData = getProfileUserDataPath()
): Promise<void> {
  const id = linkedCodexId(link.path)
  const file = linkFile(id, userData)
  await mkdir(dirname(file), { mode: 0o700, recursive: true })
  if (!(await lstat(dirname(file))).isDirectory()) {
    throw new Error('Unsafe Codex directory registry.')
  }
  try {
    await writeFile(file, JSON.stringify(link), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
  }
  await checkLinkedCodexPath(id, userData)
}
