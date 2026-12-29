import { access, readdir, readFile } from 'node:fs/promises'
import { basename, dirname, join, posix, win32 } from 'node:path'
import { windowsRegisteredInstallDirectories } from '../windows/windows-registered-install-directories'
import type { OrcaUninstallInstallKind } from '../../shared/uninstall/orca-uninstall-types'

export type OrcaInstallIdentity = {
  installKind: OrcaUninstallInstallKind
  appPath: string | null
  removeAppCommand: string | null
  /** Another Orca build that runs the same ~/.orca hook scripts. */
  otherOrcaBuildName: string | null
}

export type OrcaInstallIdentityInput = {
  platform: NodeJS.Platform
  isPackaged: boolean
  /** The running Orca executable (Electron's `exe` path). */
  exePath: string
  homeDir: string
  env: NodeJS.ProcessEnv
  linuxPackageType: 'deb' | 'rpm' | null
  exists?: (path: string) => Promise<boolean>
  readText?: (path: string) => Promise<string | null>
  listDir?: (path: string) => Promise<string[]>
}

// Both apps can use the same external agent hooks. Only offer to uninstall this app.
const SHARED_HOOK_BUNDLE_IDS = ['pub.cld.orcax', 'com.stablyai.orca']
const CASK = 'orcax'
const CASKROOMS = ['/opt/homebrew/Caskroom', '/usr/local/Caskroom']
const LINUX_PACKAGE_NAME = 'orcax'
const LINUX_PACKAGE_EXECUTABLE = '/opt/OrcaX/orcax'

function pathExists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  )
}

function readTextOrNull(path: string): Promise<string | null> {
  return readFile(path, 'utf8').catch(() => null)
}

function listDirOrEmpty(path: string): Promise<string[]> {
  return readdir(path).catch(() => [])
}

function macBundleOf(exePath: string): string | null {
  const index = exePath.indexOf('.app/')
  return index === -1 ? null : exePath.slice(0, index + '.app'.length)
}

async function otherMacBuild(
  input: Required<OrcaInstallIdentityInput>,
  own: string | null
): Promise<string | null> {
  for (const dir of ['/Applications', join(input.homeDir, 'Applications')]) {
    for (const name of await input.listDir(dir)) {
      const bundle = posix.join(dir, name)
      if (!name.endsWith('.app') || bundle === own) {
        continue
      }
      const plist = await input.readText(posix.join(bundle, 'Contents', 'Info.plist'))
      if (SHARED_HOOK_BUNDLE_IDS.some((id) => plist?.includes(`<string>${id}</string>`))) {
        return basename(name, '.app')
      }
    }
  }
  return null
}

function windowsInstallDirs(env: NodeJS.ProcessEnv, appName: string): string[] {
  return [
    ...windowsRegisteredInstallDirectories(),
    env.LOCALAPPDATA ? win32.join(env.LOCALAPPDATA, 'Programs', appName) : null,
    env.ProgramFiles ? win32.join(env.ProgramFiles, appName) : null
  ].filter((dir): dir is string => dir !== null)
}

// Mirrors config/nsis/orca-other-install-check.nsh.
async function otherWindowsBuild(
  input: Required<OrcaInstallIdentityInput>,
  own: string | null
): Promise<string | null> {
  for (const name of ['OrcaX', 'Orca']) {
    for (const dir of windowsInstallDirs(input.env, name)) {
      if (
        dir.toLowerCase() !== own?.toLowerCase() &&
        (await input.exists(win32.join(dir, `${name}.exe`)))
      ) {
        return `${name} in ${dir}`
      }
    }
  }
  return null
}

async function homebrewCask(input: Required<OrcaInstallIdentityInput>): Promise<string | null> {
  for (const root of CASKROOMS) {
    if (await input.exists(posix.join(root, CASK))) {
      return CASK
    }
  }
  return null
}

async function otherLinuxPackage(
  input: Required<OrcaInstallIdentityInput>
): Promise<string | null> {
  if (
    !(input.isPackaged && input.linuxPackageType) &&
    (await input.exists(LINUX_PACKAGE_EXECUTABLE))
  ) {
    return 'OrcaX (system package)'
  }
  return (await input.exists('/opt/Orca/orca-ide')) ? 'Orca (system package)' : null
}

export async function resolveOrcaInstallIdentity(
  raw: OrcaInstallIdentityInput
): Promise<OrcaInstallIdentity> {
  const input: Required<OrcaInstallIdentityInput> = {
    exists: pathExists,
    readText: readTextOrNull,
    listDir: listDirOrEmpty,
    ...raw
  }
  const none = { removeAppCommand: null, otherOrcaBuildName: null }
  if (input.platform === 'darwin') {
    const appPath = input.isPackaged ? macBundleOf(input.exePath) : null
    const otherOrcaBuildName = await otherMacBuild(input, appPath)
    if (!appPath) {
      return { ...none, installKind: 'unknown', appPath: null, otherOrcaBuildName }
    }
    // A cask installs into /Applications; a copy elsewhere is the user's own.
    const cask = dirname(appPath) === '/Applications' ? await homebrewCask(input) : null
    return cask
      ? {
          installKind: 'mac-homebrew',
          appPath,
          removeAppCommand: `brew uninstall --cask ${cask}`,
          otherOrcaBuildName
        }
      : { ...none, installKind: 'mac-app', appPath, otherOrcaBuildName }
  }
  if (input.platform === 'win32') {
    const appPath = input.isPackaged ? win32.dirname(input.exePath) : null
    return {
      ...none,
      installKind: appPath ? 'windows-installer' : 'unknown',
      appPath,
      otherOrcaBuildName: await otherWindowsBuild(input, appPath)
    }
  }
  if (input.platform === 'linux') {
    const otherOrcaBuildName = await otherLinuxPackage(input)
    const appImage = input.isPackaged ? input.env.APPIMAGE?.trim() || null : null
    if (appImage) {
      return {
        ...none,
        installKind: 'linux-appimage',
        appPath: appImage,
        otherOrcaBuildName
      }
    }
    if (input.isPackaged && input.linuxPackageType) {
      const manager = input.linuxPackageType === 'deb' ? 'apt' : 'dnf'
      return {
        installKind: 'linux-package',
        appPath: dirname(input.exePath),
        removeAppCommand: `sudo ${manager} remove ${LINUX_PACKAGE_NAME}`,
        otherOrcaBuildName
      }
    }
    return {
      ...none,
      installKind: 'unknown',
      appPath: null,
      otherOrcaBuildName
    }
  }
  return { ...none, installKind: 'unknown', appPath: null }
}

/** NSIS writes `Uninstall <product>.exe` beside the app. */
export async function findWindowsUninstaller(
  installDir: string,
  listDir: (path: string) => Promise<string[]> = listDirOrEmpty
): Promise<string | null> {
  const file = (await listDir(installDir)).find((name) => /^Uninstall .+\.exe$/i.test(name))
  return file ? win32.join(installDir, file) : null
}
