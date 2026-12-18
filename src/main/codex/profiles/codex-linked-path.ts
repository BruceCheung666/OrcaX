import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { lstat, mkdir, realpath, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { isLinkedCodexProfileId } from '../../../shared/agent-accounts/codex/codex-profiles'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'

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

export function linkedCodexIdForHome(path: string): string | undefined {
  if (!isAbsolute(path) || !hasAppEnvironment()) {
    return undefined
  }
  const id = linkedCodexId(path)
  return existsSync(linkFile(id, getProfileUserDataPath())) ? id : undefined
}

export function readCodexLink(id: string, userData = getProfileUserDataPath()): DirectoryIdentity {
  try {
    const file = linkFile(id, userData)
    const stats = lstatSync(file)
    if (
      !lstatSync(dirname(file)).isDirectory() ||
      !stats.isFile() ||
      stats.nlink !== 1 ||
      stats.size > 32768
    ) {
      throw new Error('Invalid Codex directory binding.')
    }
    const link: unknown = JSON.parse(readFileSync(file, 'utf8'))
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

export async function assertIndependentCodexPath(
  path: string,
  otherAccounts: readonly string[] = [],
  userData = getProfileUserDataPath()
): Promise<void> {
  if (
    !isAbsolute(path) ||
    dirname(path) === path ||
    comparable(await realpath(dirname(path))) !== comparable(dirname(path))
  ) {
    throw new Error('Linked Codex directory parent is unsafe.')
  }
  const reserved = new Set([
    join(homedir(), '.codex'),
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
      throw new Error('Reserved Codex directory.')
    }
    const actual = await realpath(root).catch((error: unknown) => {
      if (isDefinitiveAbsence(error)) {
        return undefined
      }
      throw error
    })
    if (actual && directoryOverlaps(actual, path)) {
      throw new Error('Reserved Codex directory.')
    }
  }
}

export async function codexDirectoryIdentity(path: string): Promise<DirectoryIdentity> {
  const stat = await lstat(path, { bigint: true })
  const canonical = await realpath(path)
  if (
    !stat.isDirectory() ||
    comparable(canonical) !== comparable(path) ||
    (process.platform !== 'win32' &&
      ((stat.mode & 0o022n) !== 0n || (process.getuid && stat.uid !== BigInt(process.getuid()))))
  ) {
    throw new Error('Unsafe Codex directory.')
  }
  return { path: canonical, identity: [stat.dev, stat.ino, stat.birthtimeNs].join(':') }
}

export async function checkLinkedCodexPath(
  id: string,
  userData = getProfileUserDataPath()
): Promise<string> {
  const link = readCodexLink(id, userData)
  await assertIndependentCodexPath(link.path, [], userData)
  const current = await codexDirectoryIdentity(link.path)
  if (link.identity !== current.identity || current.path !== link.path) {
    throw new Error('Codex directory was replaced.')
  }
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
