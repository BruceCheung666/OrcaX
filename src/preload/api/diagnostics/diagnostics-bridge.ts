import { ipcRenderer } from 'electron'
import type { PreloadApi } from '../../api-types'

export const diagnosticsApi = {
  getStatus: () => ipcRenderer.invoke('diagnostics:getStatus'),
  exportBundle: () => ipcRenderer.invoke('diagnostics:exportBundle'),
  readFrameWindowState: () => ipcRenderer.invoke('diagnostics:readFrameWindowState')
} satisfies PreloadApi['diagnostics']
