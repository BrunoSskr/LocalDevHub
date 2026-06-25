import { app, BrowserWindow, Menu, Tray } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import * as settingsStore from './settingsStore'
import { showOverlay } from './overlay'

export function createTray(mainWindow: BrowserWindow): Tray | null {
  try {
    const iconPath = is.dev
      ? join(process.cwd(), 'public/icon.ico')
      : join(process.resourcesPath, 'icon.ico')

    const tray = new Tray(iconPath)

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show DevHub',
        click: () => {
          mainWindow.show()
          mainWindow.focus()
        },
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ])

    tray.setContextMenu(contextMenu)
    tray.setToolTip('DevHub')

    tray.on('click', () => {
      if (settingsStore.get('trayClickAction') === 'overlay') {
        showOverlay()
        return
      }
      mainWindow.show()
      mainWindow.focus()
    })

    // Double-click always opens the window, even when single-click is set
    // to the quick-search overlay.
    tray.on('double-click', () => {
      mainWindow.show()
      mainWindow.focus()
    })

    return tray
  } catch (err) {
    console.error('Failed to create system tray:', err)
    return null
  }
}
