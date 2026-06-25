import { BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import * as settingsStore from './settingsStore'

let overlayWindow: BrowserWindow | null = null

export function createOverlayWindow(): BrowserWindow {
  const w = settingsStore.get('overlayWidth')
  const h = settingsStore.get('overlayHeight')

  overlayWindow = new BrowserWindow({
    width: w,
    height: h,
    frame: false,
    transparent: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    overlayWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/overlay.html`)
  } else {
    overlayWindow.loadFile(join(__dirname, '../renderer/overlay.html'))
  }

  overlayWindow.on('blur', () => overlayWindow?.hide())

  ipcMain.on('overlay:hide', () => overlayWindow?.hide())

  return overlayWindow
}

export function showOverlay(): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return
  if (overlayWindow.isVisible()) {
    overlayWindow.hide()
    return
  }

  const w    = settingsStore.get('overlayWidth')
  const h    = settingsStore.get('overlayHeight')
  const vPos = settingsStore.get('overlayVerticalPosition')

  overlayWindow.setSize(w, h)

  const cursor  = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const { bounds } = display
  const x = Math.round(bounds.x + (bounds.width - w) / 2)
  const y = Math.round(bounds.y + bounds.height * (vPos / 100))

  overlayWindow.setPosition(x, y)
  overlayWindow.show()
  overlayWindow.focus()
}

export function hideOverlay(): void {
  overlayWindow?.hide()
}
