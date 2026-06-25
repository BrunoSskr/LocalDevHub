import { ipcMain } from 'electron'
import { getMainWindow } from '../mainWindow'
import { hideOverlay } from '../overlay'

export function registerNavigationHandlers(): void {
  ipcMain.handle('app:navigateTo', (_event, target: unknown) => {
    hideOverlay()
    const win = getMainWindow()
    if (!win || win.isDestroyed()) return
    win.show()
    win.focus()
    win.webContents.send('app:navigateTo', target)
  })
}
