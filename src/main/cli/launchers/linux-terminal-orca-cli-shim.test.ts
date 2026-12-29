import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureLinuxTerminalOrcaCliShimDir } from './linux-terminal-orca-cli-shim'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function writeExecutable(path: string, body: string): void {
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 })
}

function createShimFixture() {
  const root = mkdtempSync(join(tmpdir(), 'orca-cli-shim-'))
  roots.push(root)
  const resourcesPath = join(root, 'resources')
  mkdirSync(join(resourcesPath, 'bin'), { recursive: true })
  writeExecutable(join(resourcesPath, 'bin', 'orcax'), 'echo "cli $*"')
  // An AppImage mount puts its Electron binary, also named orcax, on the inherited PATH.
  const appDir = join(root, 'appdir')
  mkdirSync(appDir)
  writeExecutable(join(appDir, 'orcax'), 'echo gui; exit 133')

  const options = { userDataPath: join(root, 'userData'), resourcesPath, appImagePath: null }
  const shimDir = ensureLinuxTerminalOrcaCliShimDir(options)
  if (!shimDir) {
    throw new Error('shim dir was not created')
  }
  const env = { ...process.env, PATH: `${shimDir}:${appDir}:/usr/bin:/bin` }
  const run = (command: string) => execFileSync('bash', ['-c', command], { env }).toString()
  return { options, shimDir, run }
}

describe.skipIf(process.platform === 'win32')('ensureLinuxTerminalOrcaCliShimDir', () => {
  it('routes the advertised orcax name to the CLI ahead of a same-named GUI binary', () => {
    const { options, shimDir, run } = createShimFixture()
    for (const command of ['orcax', 'orca', 'orca-ide']) {
      expect(run(`${command} claude-teams --x`)).toBe('cli claude-teams --x\n')
    }

    // Every PTY spawn re-ensures the shims; an unchanged one must not be republished.
    const inodes = () =>
      ['orcax', 'orca', 'orca-ide'].map((name) => statSync(join(shimDir, name)).ino)
    const before = inodes()
    expect(ensureLinuxTerminalOrcaCliShimDir(options)).toBe(shimDir)
    expect(inodes()).toEqual(before)
  })

  it('makes both aliases follow an orcax shim rewritten by an older build', () => {
    const { run, shimDir } = createShimFixture()
    writeExecutable(join(shimDir, 'orcax'), 'echo "older $*"')

    expect(run('orca claude-teams')).toBe('older claude-teams\n')
    expect(run('orca-ide claude-teams')).toBe('older claude-teams\n')
  })

  it('restores both entries when the shim dir is deleted mid-session', () => {
    const { options, shimDir, run } = createShimFixture()
    rmSync(shimDir, { recursive: true })

    expect(ensureLinuxTerminalOrcaCliShimDir(options)).toBe(shimDir)
    for (const command of ['orcax', 'orca', 'orca-ide']) {
      expect(run(`${command} claude-teams`)).toBe('cli claude-teams\n')
    }
  })
})

describe.skipIf(process.platform !== 'linux')('orca command in Linux terminals', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'orca-cli-shim-'))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  })

  function installApp(reply: string): string {
    const resourcesPath = join(root, 'app', 'resources')
    rmSync(join(root, 'app'), { recursive: true, force: true })
    mkdirSync(join(resourcesPath, 'bin'), { recursive: true })
    writeFileSync(join(resourcesPath, 'bin', 'orcax'), `#!/bin/sh\necho '${reply}'\n`, {
      mode: 0o755
    })
    return resourcesPath
  }

  // Without this command, an agent's `orca` starts GNOME's screen reader.
  it('reaches this app when APPIMAGE cannot be verified, and nothing that replaces it', () => {
    vi.stubEnv('APPIMAGE', join(root, 'moved-away.AppImage'))
    const shimDir = ensureLinuxTerminalOrcaCliShimDir({
      userDataPath: join(root, 'user-data'),
      appImageCacheRootPath: join(root, 'cache'),
      resourcesPath: installApp('this app')
    })
    const runOrca = (): string =>
      execFileSync(join(shimDir ?? 'no-shim', 'orca'), { encoding: 'utf8', stdio: 'pipe' })

    expect(runOrca()).toBe('this app\n')
    installApp('something else')
    expect(runOrca).toThrow('orcax is unavailable')
  })

  it('reaches a deb app upgraded in place while it runs with an inherited APPIMAGE', () => {
    vi.stubEnv('APPIMAGE', join(root, 'another-app.AppImage'))
    const resourcesPath = installApp('this app')
    writeFileSync(join(resourcesPath, 'package-type'), 'deb')
    const shimDir = ensureLinuxTerminalOrcaCliShimDir({
      userDataPath: join(root, 'user-data'),
      appImageCacheRootPath: join(root, 'cache'),
      resourcesPath
    })

    installApp('upgraded app')
    expect(execFileSync(join(shimDir ?? 'no-shim', 'orca'), { encoding: 'utf8' })).toBe(
      'upgraded app\n'
    )
  })
})
