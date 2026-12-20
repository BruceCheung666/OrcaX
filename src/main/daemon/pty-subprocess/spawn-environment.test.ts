import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createPtyShellLaunchPlan } from './shell-launch-plan'
import { createDaemonPtyEnvironment } from './spawn-environment'
import type { PtySubprocessOptions } from './pty-subprocess'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('runs only the pinned provider program without restoring the daemon account or a shell fallback', () => {
  vi.stubEnv('OPENAI_API_KEY', 'stale-test-login')
  vi.stubEnv('ORCA_CODEX_HOME', 'stale-host-home')
  vi.stubEnv('CODEX_HOME', 'stale-host-home')
  const argv = ['-m', 'example', '--', 'literal & "prompt"']
  const program = resolve('test-tools', 'codex')
  const opts: PtySubprocessOptions = {
    sessionId: 'pane',
    cols: 80,
    rows: 24,
    cwd: resolve('workspace'),
    launchAgent: 'codex-third-party',
    codexProviderId: 'blue',
    env: {
      CODEX_HOME: resolve('managed', 'blue'),
      ORCAX_CODEX_PROVIDER_API_KEY: 'ephemeral-test-grant'
    },
    codexProviderProgram: { program, args: argv },
    shellOverride: 'different-shell',
    terminalShellArgs: ['-c', 'echo shell']
  }
  const env = createDaemonPtyEnvironment(opts)
  const plan = createPtyShellLaunchPlan(opts, env)
  expect(env.OPENAI_API_KEY).toBeUndefined()
  expect(env.ORCA_CODEX_HOME).toBeUndefined()
  expect(env.CODEX_HOME).toBe(resolve('managed', 'blue'))
  expect(env.ORCAX_CODEX_PROVIDER_API_KEY).toBe('ephemeral-test-grant')
  expect(plan.shellPath).toBe(program)
  expect(plan.shellArgs).toEqual(['-m', 'example', '--', 'literal & "prompt"'])
  expect(plan.startupCommandDeliveredInShellArgs).toBe(true)
  expect(plan.windowsFallbackAttempts).toEqual([])
  expect(() =>
    createPtyShellLaunchPlan({ ...opts, codexProviderProgram: undefined }, env)
  ).toThrow()
  expect(() => createPtyShellLaunchPlan({ ...opts, launchAgent: 'codex' }, env)).toThrow()
  expect(() => createPtyShellLaunchPlan({ ...opts, codexProviderId: undefined }, env)).toThrow()
})

it('drops the inherited Chromium crashpad pipe but keeps an explicit one (#19792)', () => {
  vi.stubEnv('Chrome_Crashpad_Pipe_Name', '\\\\.\\pipe\\crashpad_999999_DEADBEEFCAFEBABE')

  const env = createDaemonPtyEnvironment({
    sessionId: 'pane',
    cols: 80,
    rows: 24,
    env: { CHROME_CRASHPAD_PIPE_NAME: 'explicit' }
  })

  expect(
    Object.entries(env).filter(([key]) => key.toUpperCase() === 'CHROME_CRASHPAD_PIPE_NAME')
  ).toEqual([['CHROME_CRASHPAD_PIPE_NAME', 'explicit']])
})

it.skipIf(process.platform !== 'win32')(
  'exports the pane handle from a daemon PowerShell PTY (#49580)',
  () => {
    const opts = {
      sessionId: 'pane',
      cols: 80,
      rows: 24,
      cwd: 'C:\\work',
      shellOverride: 'powershell.exe',
      env: { ORCA_TERMINAL_HANDLE: 'term_daemon', ORCA_RUNTIME_SOURCE_ID: 'install-1' }
    }
    const env = createDaemonPtyEnvironment(opts)
    createPtyShellLaunchPlan(opts, env)

    expect(env.WSLENV?.split(':')).toEqual(
      expect.arrayContaining(['ORCA_TERMINAL_HANDLE/u', 'ORCA_RUNTIME_SOURCE_ID/u'])
    )
  }
)

it('suppresses the Oh-My-Zsh update prompt only for startup commands, keeping caller overrides', () => {
  vi.stubEnv('DISABLE_AUTO_UPDATE', undefined)
  const launchEnv = (opts: Partial<PtySubprocessOptions>): Record<string, string> => {
    const spawn = { sessionId: 'pane', cols: 80, rows: 24, ...opts }
    const env = createDaemonPtyEnvironment(spawn)
    createPtyShellLaunchPlan(spawn, env)
    return env
  }

  expect(launchEnv({ command: 'codex' }).DISABLE_AUTO_UPDATE).toBe('true')
  expect(launchEnv({}).DISABLE_AUTO_UPDATE).toBeUndefined()
  expect(
    launchEnv({ command: 'codex', envToDelete: ['DISABLE_AUTO_UPDATE'] }).DISABLE_AUTO_UPDATE
  ).toBeUndefined()
  expect(
    launchEnv({ command: 'codex', env: { DISABLE_AUTO_UPDATE: 'false' } }).DISABLE_AUTO_UPDATE
  ).toBe('false')
})

it('strips the compatibility layer Windows applied to Orca.exe before spawning a pane (#58145)', () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  vi.stubEnv('__COMPAT_LAYER', 'DetectorsAppHealth')

  const env = createDaemonPtyEnvironment({ sessionId: 'pane', cols: 80, rows: 24 })

  expect(env.__COMPAT_LAYER).toBeUndefined()
})
