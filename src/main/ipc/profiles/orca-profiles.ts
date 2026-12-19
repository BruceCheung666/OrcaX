import { ipcMain } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import type { OrcaProfileListResult } from '../../../shared/orca-profiles/orca-profiles'
import { getOrcaProfileListState } from '../../orca-profiles/profile-index-store'
import { isMultiProfileUiEnabled } from '../../orca-profiles/profile-ui-scope'
import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'
import type { RegisterOrcaProfileHandlersOptions } from './orca-profile-action-handlers'

export function registerOrcaProfileHandlers(
  store: Store,
  options: RegisterOrcaProfileHandlersOptions = {}
): void {
  ipcMain.handle('orcaProfiles:list', (): OrcaProfileListResult => ({
    ...getOrcaProfileListState(),
    multiProfileUi: isMultiProfileUiEnabled()
  }))

  registerLazyIpcHandleGroup(
    [
      'orcaProfiles:createLocal',
      'orcaProfiles:switch',
      'orcaProfiles:transferProject',
      'orcaProfiles:findProjectProfiles'
    ],
    async (ipc) => {
      const { registerOrcaProfileActionHandlers } = await import('./orca-profile-action-handlers')
      registerOrcaProfileActionHandlers(store, options, ipc)
    }
  )
}
