import { ipcRenderer } from 'electron'
import type { Sub2ApiAccountsApi } from '../../../shared/agent-accounts/usage-credentials/sub2api-accounts'

export const sub2apiAccountsApi: Sub2ApiAccountsApi = {
  list: () => ipcRenderer.invoke('sub2apiAccounts:list'),
  test: (draft) => ipcRenderer.invoke('sub2apiAccounts:test', draft),
  save: (draft) => ipcRenderer.invoke('sub2apiAccounts:save', draft),
  remove: (id) => ipcRenderer.invoke('sub2apiAccounts:remove', id)
}
