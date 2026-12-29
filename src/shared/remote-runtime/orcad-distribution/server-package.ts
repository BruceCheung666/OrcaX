import { basename } from 'node:path'

export const SERVER_PACKAGE_NAME = 'orcax-server'
export const SERVER_CLI_NAME = 'orcax'
export const SERVER_BUNDLE_DIR = 'orcax-runtime'
export const SERVER_ENTRY = 'server.js'
export const SERVER_LAUNCHER = 'launcher.js'
export const SERVER_SELECTION_ENTRY = 'server/select-runtime'
export const SERVER_TERMINAL_HOST = 'orcax-terminal-host'
export const SERVER_SIDECAR = 'orcax-sidecar'
export const SERVER_PROVIDER_EXEC = 'orcax-provider-exec'

// The server archive and the SSH installer share the same verified bytes under different names.
const SERVER_NATIVE_PACKAGE_FILES = [
  ['bin/orca-terminal-host', `bin/${SERVER_TERMINAL_HOST}`],
  ['bin/orca-provider-exec', `bin/${SERVER_PROVIDER_EXEC}`]
] as const

export const SERVER_NODE_PACKAGE_FILES = [
  ['orcad.js', SERVER_LAUNCHER],
  ['orcad-server.js', SERVER_ENTRY],
  ...SERVER_NATIVE_PACKAGE_FILES
] as const

export const SERVER_BUN_PACKAGE_FILES = [
  ['orcad', SERVER_PACKAGE_NAME],
  ['bin/orca-sidecar', `bin/${SERVER_SIDECAR}`],
  ...SERVER_NATIVE_PACKAGE_FILES
] as const

export const SERVER_PACKAGE_FILES: ReadonlyMap<string, string> = new Map<string, string>([
  ...SERVER_NODE_PACKAGE_FILES,
  ...SERVER_BUN_PACKAGE_FILES
])

export function serverPackageFile(filename: string): string {
  return SERVER_PACKAGE_FILES.get(filename) ?? filename
}

export function isServerBundle(directory: string): boolean {
  return basename(directory) === SERVER_BUNDLE_DIR
}
