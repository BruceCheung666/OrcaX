import { isAbsolute, join } from 'node:path'
import { accessSync, constants } from 'node:fs'
import { isBunCompiledExecutable } from '#shared/runtime/bun-compiled-executable'
import { stripInternalCompileCacheEnv } from '#shared/runtime/internal-compile-cache-env'
import { RuntimeClientError } from '../connection/types'

// Node has already read these; clear them before the CLI can start a child that inherits them.
stripInternalCompileCacheEnv()

const electron = process.env.ORCA_CLI_ELECTRON_EXECUTABLE
delete process.env.ORCA_CLI_ELECTRON_EXECUTABLE
const packagedElectron = electron && isAbsolute(electron) ? electron : null

const appRoot = process.env.ORCA_CLI_APP_ROOT
delete process.env.ORCA_CLI_APP_ROOT
// A compiled runtime lives in the profile and its __dirname names the build machine's checkout.
const packagedAppRoot = isBunCompiledExecutable() && appRoot && isAbsolute(appRoot) ? appRoot : null

// Accept the public CLI variables without leaking duplicate credentials to child processes.
export function applyOrcaXCliEnvironment(): void {
  for (const key of [
    'USER_DATA_PATH',
    'APP_EXECUTABLE',
    'SERVE_RUNTIME',
    'TERMINAL_HANDLE',
    'ENVIRONMENT',
    'PAIRING_CODE',
    'INSTANCE_ID',
    'TERMINAL_PROCESS_CEILING',
    'TERMINAL_MEMORY_MAX',
    'TERMINAL_MEMORY_SWAP_MAX'
  ]) {
    const name = `ORCAX_${key}`
    const value = process.env[name]
    if (value !== undefined) {
      process.env[`ORCA_${key}`] = key === 'SERVE_RUNTIME' && value === 'server' ? 'orcad' : value
      delete process.env[name]
    }
  }
}

export function getPackagedElectronExecutable(): string | null {
  return packagedElectron
}

/** `<Resources>/app.asar.unpacked` of the app whose launcher started this compiled runtime. */
export function getPackagedAppRoot(): string | null {
  return packagedAppRoot
}

/** App-owned operations retain the root app's update and process identity. */
export function reenterPackagedElectron(): void {
  if (!packagedElectron || process.platform === 'win32') {
    return
  }
  const execve = process.execve
  if (!execve) {
    throw new RuntimeClientError(
      'unsupported_runtime',
      'The installed OrcaX runtime is unavailable. Reinstall OrcaX and try again.'
    )
  }
  const entryScript =
    isBunCompiledExecutable() && packagedAppRoot
      ? join(packagedAppRoot, 'out', 'cli', 'index.js')
      : process.argv[1]
  try {
    accessSync(packagedElectron, constants.X_OK)
    accessSync(entryScript, constants.R_OK)
  } catch {
    throw new RuntimeClientError(
      'app_not_found',
      'The installed OrcaX app is unavailable. Reinstall OrcaX and try again.'
    )
  }
  execve.call(
    process,
    packagedElectron,
    [packagedElectron, entryScript, ...process.argv.slice(2)],
    {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1'
    }
  )
}
