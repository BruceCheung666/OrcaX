import { join } from 'node:path'
import { APP_CLI_NAME } from '../../../shared/app-lifecycle/identity/app-identity'

export const LINUX_CLI_COMMAND_NAME = APP_CLI_NAME

// Keep path-only callers independent of cli-installer's Electron dependency.
export function getBundledLauncherPath(
  platform: NodeJS.Platform,
  resourcesPath: string
): string | null {
  if (platform === 'darwin' || platform === 'linux') {
    return join(resourcesPath, 'bin', APP_CLI_NAME)
  }
  if (platform === 'win32') {
    return join(resourcesPath, 'bin', `${APP_CLI_NAME}.exe`)
  }
  return null
}
