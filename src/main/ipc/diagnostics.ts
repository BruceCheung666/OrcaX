import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { open } from 'node:fs/promises'
import { arch, platform, release } from 'node:os'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import { collectDiagnosticBundle, getDiagnosticsStatus } from '../observability'
import {
  cleanupLocalTransferPath,
  createSiblingTransferPath,
  inspectDownloadDestination,
  promoteDownloadedFile
} from './filesystem/downloads/filesystem-download-promotion'

export function registerDiagnosticsHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('diagnostics:getStatus', () => getDiagnosticsStatus())
  ipc.handle('diagnostics:exportBundle', async (event): Promise<boolean> => {
    if (!getDiagnosticsStatus().localFileEnabled) {
      throw new Error('Local diagnostics are disabled')
    }
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options = {
      defaultPath: `orcax-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.ndjson`,
      filters: [{ name: 'NDJSON', extensions: ['ndjson'] }]
    }
    const { canceled, filePath } = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)
    if (canceled || !filePath || event.sender.isDestroyed()) {
      return false
    }

    // The renderer supplies neither the destination nor the contents of the export.
    const { existed } = await inspectDownloadDestination(filePath)
    const { payload } = await collectDiagnosticBundle({
      appVersion: app.getVersion(),
      platform: platform(),
      arch: arch(),
      osRelease: release()
    })
    const staging = createSiblingTransferPath(filePath, 'ndjson')
    const file = await open(staging, 'wx', 0o600)
    try {
      try {
        await file.writeFile(payload, 'utf8')
      } finally {
        await file.close()
      }
      await promoteDownloadedFile(staging, filePath, existed)
      return true
    } catch (error) {
      await cleanupLocalTransferPath(staging)
      throw error
    }
  })
}
