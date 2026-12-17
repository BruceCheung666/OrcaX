import { APP_CLI_NAME } from '../app-lifecycle/identity/app-identity'
import { getAppEnvironment, hasAppEnvironment } from '../app-lifecycle/app-environment'

export function getOrcaCliCommandNameForPlatform(platform: NodeJS.Platform): string {
  return platform === 'win32' ? `${APP_CLI_NAME}.exe` : APP_CLI_NAME
}

/** Session messages still carry the original enum on the wire. */
export function publicCliCommand(command?: string): string {
  return command === 'orca-dev' || command === `${APP_CLI_NAME}-dev`
    ? `${APP_CLI_NAME}-dev`
    : APP_CLI_NAME
}

/** The GNOME-conflict `orca-ide` rename is desktop-only: SSH relays and headless Orca servers put plain `orca` on PATH. */
export function skipsLinuxOrcaCliRename(isRemote: boolean | undefined): boolean {
  if (isRemote) {
    return true
  }
  // Only a headless server publishes its own launcher; Windows ones (WSL launches) keep the rename.
  const launcher = hasAppEnvironment() ? getAppEnvironment().getCliLauncherPath?.() : null
  return !!launcher && (launcher.endsWith('/orcax') || launcher.endsWith('/orca'))
}
