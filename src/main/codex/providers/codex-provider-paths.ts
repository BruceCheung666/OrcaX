import { chmod, lstat, mkdir, readdir } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import { isCodexProviderId } from '../../../shared/agent-accounts/codex/codex-providers'
import { DEFAULT_LOCAL_ORCA_PROFILE_ID } from '../../../shared/orca-profiles/orca-profiles'
import { hardenWindowsCredentialPath } from '../../../shared/secure-storage/windows-credential-file-io'
import {
  getOrcaProfileDirectory,
  getProfileUserDataPath
} from '../../orca-profiles/profile-storage-paths'
import { orcadServedProfileId } from '../../orcad/orcad-served-profile'
import { providerEntry } from './codex-provider-files'

export { providerEntry, readProviderFile } from './codex-provider-files'

let desktopProfile: { root: string; id: string } | undefined

export function recordDesktopProviderProfile(id: string): void {
  desktopProfile = { root: getProfileUserDataPath(), id }
}

// A pending profile switch changes the index before the current host has shut down.
function hostProfileId(root: string): string {
  const served = orcadServedProfileId()
  if (served) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(served)) {
      throw new CodexProviderError('invalidRoot')
    }
    return served
  }
  return desktopProfile?.root === root ? desktopProfile.id : DEFAULT_LOCAL_ORCA_PROFILE_ID
}

function providerRoot(): string {
  const data = getProfileUserDataPath()
  if (!isAbsolute(data)) {
    throw new CodexProviderError('invalidRoot')
  }
  return join(getOrcaProfileDirectory(hostProfileId(data), data), 'codex-providers')
}

export function codexProviderHome(id: string): string {
  if (!isCodexProviderId(id)) {
    throw new CodexProviderError('invalidId')
  }
  return join(providerRoot(), id)
}

async function ensureOwnedDirectory(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 })
  const entry = await lstat(path)
  if (!entry.isDirectory() || (process.getuid && entry.uid !== process.getuid())) {
    throw new CodexProviderError('unsafeDirectory')
  }
  return entry
}

export async function ensurePrivateDirectory(path: string): Promise<void> {
  const entry = await ensureOwnedDirectory(path)
  if (process.platform === 'win32') {
    await hardenWindowsCredentialPath(path, true)
  } else if ((entry.mode & 0o7777) !== 0o700) {
    await chmod(path, 0o700)
  }
}

// Restrict the parent before creating any descendant. Keys and bindings never live in CODEX_HOME.
export async function ensureProviderDirectory(
  id: string,
  kind: 'home' | 'private'
): Promise<string> {
  const home = codexProviderHome(id)
  const root = dirname(home)
  await ensureOwnedDirectory(dirname(dirname(root)))
  await ensureOwnedDirectory(dirname(root))
  await ensurePrivateDirectory(root)
  const path = kind === 'home' ? home : join(root, '.private')
  await ensurePrivateDirectory(path)
  if (kind === 'home') {
    const entries = await readdir(path, { withFileTypes: true })
    await Promise.all(
      entries.map(async (entry) => {
        const name = entry.name.toLowerCase()
        const current = await providerEntry(join(path, entry.name))
        if (!current) {
          return
        }
        if (
          (!current.isDirectory() && !(current.isFile() && current.nlink === 1)) ||
          name === 'auth.json' ||
          name === '.credentials.json' ||
          name === 'auth' ||
          name === 'managed_config.toml'
        ) {
          throw new CodexProviderError('unsafeHome')
        }
      })
    )
  }
  return path
}
