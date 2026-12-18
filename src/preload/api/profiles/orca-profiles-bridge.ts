import { ipcRenderer } from 'electron'
import type { PreloadApi } from '../../api-types'
import type {
  OrcaProfileListResult,
  SwitchOrcaProfileResult,
  TransferOrcaProfileProjectResult
} from '../../../shared/orca-profiles/orca-profiles'
import { prepareAndInvokeAppRestart } from '../../renderer/restart/renderer-restart-wiring'
import { awaitBeforeUnloadCheckpoint } from '../../renderer/renderer-runtime'

// Keep the previous preload shape for clients that still probe account support.
async function unavailable(): Promise<never> {
  throw new Error('cloud_unavailable')
}

export const orcaProfilesApi = {
  initialManagedDevice: false,
  list: () => ipcRenderer.invoke('orcaProfiles:list'),
  authStatus: async () => {
    const { activeProfileId }: OrcaProfileListResult = await ipcRenderer.invoke('orcaProfiles:list')
    return { activeProfileId, configured: false, state: 'local', persistence: 'none' }
  },
  onAuthStatusChanged: () => () => {},
  onSignInProgressChanged: () => () => {},
  createLocal: (args) => ipcRenderer.invoke('orcaProfiles:createLocal', args),
  createCloudLinked: unavailable,
  switchProfile: (args) =>
    prepareAndInvokeAppRestart(
      window,
      (): Promise<SwitchOrcaProfileResult> => ipcRenderer.invoke('orcaProfiles:switch', args),
      awaitBeforeUnloadCheckpoint,
      (result) => result.status !== 'already-active'
    ),
  transferProject: async (args) => {
    const invoke = (): Promise<TransferOrcaProfileProjectResult> =>
      ipcRenderer.invoke('orcaProfiles:transferProject', args)
    if (args.mode !== 'move') {
      return invoke()
    }
    const current: OrcaProfileListResult = await ipcRenderer.invoke('orcaProfiles:list')
    if (args.sourceProfileId !== current.activeProfileId) {
      return invoke()
    }
    return prepareAndInvokeAppRestart(
      window,
      invoke,
      awaitBeforeUnloadCheckpoint,
      (result) => result.status === 'transferred' && result.appExit !== undefined
    )
  },
  findProjectProfiles: (args) => ipcRenderer.invoke('orcaProfiles:findProjectProfiles', args),
  connectCurrent: unavailable,
  signInProgress: async () => null,
  cancelSignIn: async () => {},
  refreshAuth: unavailable,
  signOutCurrent: unavailable,
  selectOrg: unavailable,
  openCloudConsole: unavailable,
  accountDeletionPreview: unavailable,
  accountDeletionStart: unavailable
} satisfies PreloadApi['orcaProfiles']
