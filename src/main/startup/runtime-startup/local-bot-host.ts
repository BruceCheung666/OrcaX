import { join } from 'node:path'
import { getLoadedBrowserHub, whenBrowserHubLoaded } from '../../browser/hub/browser-hub-loader'
import { installGoogleSetupHostWatch } from '../../google/google-setup-host-watch'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { onSystemResume } from '../../power/system-power-lifecycle'
import { whenBotSubsystemsLoaded } from '../../runtime/construction/bot-subsystems-slot'
import { mainProcessState as state } from '../main-process-state'

export function installLocalBotHost(serve: boolean): void {
  const { runtime } = state.core
  const { store } = state
  if (!runtime || !store) {
    return
  }
  const userDataPath = getProfileUserDataPath()
  const isFenced = () => state.isQuitting || state.core.runtime !== runtime
  whenBotSubsystemsLoaded(({ installConnectorHost }) => {
    if (isFenced()) {
      return
    }
    const host = installConnectorHost({
      runtime,
      store,
      userDataPath,
      kind: serve ? 'serve' : 'desktop',
      isFenced
    })
    state.core.stopLocalBotHost = host.stop
    onSystemResume(host.refreshLinearLogins)
  })
  installGoogleSetupHostWatch(runtime, {
    setStandingDownloadClaim: (resolver) => {
      whenBrowserHubLoaded(({ browserManager }) =>
        browserManager.setStandingDownloadClaim(resolver)
      )
    },
    getWorktreeIdForTab: (id) => getLoadedBrowserHub()?.browserManager.getWorktreeIdForTab(id),
    keyStagingDir: join(userDataPath, 'google-setup-keys')
  })
}
