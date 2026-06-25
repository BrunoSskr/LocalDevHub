import { app, BrowserWindow, screen, shell, ipcMain, globalShortcut, dialog, clipboard } from 'electron'
import type { Tray } from 'electron'
import fs from 'fs'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { initDatabase } from './modules/database'
import { checkMissingFiles, backfillFileIds } from './modules/startup-check'
import { getFileId } from './modules/fileId'
import { watcherService } from './modules/watcher'
import { registerWatcherHandlers } from './modules/ipc/watcher'
import { registerProjectHandlers } from './modules/ipc/projects'
import { registerResourceHandlers } from './modules/ipc/resources'
import { registerTagHandlers } from './modules/ipc/tags'
import { registerSearchHandlers } from './modules/ipc/search'
import { registerSettingsHandlers } from './modules/ipc/settings'
import * as settingsStore from './modules/settingsStore'
import type { WindowBoundsState } from './modules/settingsStore'
import { registerTypeHandlers } from './modules/ipc/types'
import { registerNavigationHandlers } from './modules/ipc/navigation'
import { createTray } from './modules/tray'
import { createOverlayWindow, showOverlay } from './modules/overlay'
import { readShellVerbState } from './modules/shellVerb'
import { registerContextMenuHandlers } from './modules/contextmenu'
import { pathTrackerService } from './modules/pathTracker'
import { setMainWindow } from './modules/mainWindow'
import { initDataBroadcaster } from './modules/dataBroadcaster'
import { seedTutorialIfFirstRun } from './modules/tutorial'

const lock = app.requestSingleInstanceLock()
if (!lock) {
  app.quit()
}

// Shell-invocation state — collects paths arriving from Explorer context-menu clicks.
// Windows fires one process per selected item; we debounce 200 ms and dedupe before acting.
let pendingShellPaths: string[] = []
let shellBatchTimer: ReturnType<typeof setTimeout> | null = null
let shellWindowReady = false

function extractShellPaths(argv: string[]): string[] {
  // Skip the executable itself (argv[0]); in production argv[1] is the file path.
  // Filter to absolute Windows paths only; ignore .js/.asar (Electron internals in dev).
  return argv.slice(1).filter(
    arg => /^[A-Za-z]:\\.+/.test(arg) && !arg.endsWith('.js') && !arg.endsWith('.asar'),
  )
}

function flushShellPaths(): void {
  if (!shellWindowReady || !mainWindow || pendingShellPaths.length === 0) return
  const paths = [...new Set(pendingShellPaths)]
  pendingShellPaths = []
  shellBatchTimer = null

  mainWindow.show()
  mainWindow.focus()

  const items = paths.map((p) => ({ path: p, fileId: getFileId(p) }))
  mainWindow.webContents.send('app:shellPaths', { items })
}

function queueShellPaths(paths: string[]): void {
  if (paths.length === 0) return
  pendingShellPaths.push(...paths)
  if (shellBatchTimer) clearTimeout(shellBatchTimer)
  shellBatchTimer = setTimeout(() => {
    shellBatchTimer = null
    flushShellPaths()
  }, 200)
}

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false

// One-time balloon so users know the app is still alive after hiding to tray
function showTrayHintOnce(): void {
  if (settingsStore.wasTrayHintShown()) return
  settingsStore.markTrayHintShown()
  tray?.displayBalloon({
    iconType: 'info',
    title: 'DevHub is still running',
    content:
      'DevHub keeps running in the system tray. Right-click the tray icon and choose Quit to exit — or change this behavior in Settings → Window & Tray.',
  })
}

// ── Window-bounds helpers ─────────────────────────────────────────────────────

function clampBoundsToScreen(b: WindowBoundsState): { x: number; y: number; width: number; height: number } {
  const display = screen.getDisplayMatching({ x: b.x, y: b.y, width: b.width, height: b.height })
  const { workArea } = display
  const width  = Math.min(Math.max(b.width,  900), workArea.width)
  const height = Math.min(Math.max(b.height, 600), workArea.height)
  const x = Math.max(workArea.x, Math.min(b.x, workArea.x + workArea.width  - width))
  const y = Math.max(workArea.y, Math.min(b.y, workArea.y + workArea.height - height))
  return { x, y, width, height }
}

let saveBoundsTimer: ReturnType<typeof setTimeout> | null = null

function saveBoundsNow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (!settingsStore.get('rememberWindowBounds')) return
  settingsStore.saveWindowBounds({
    ...mainWindow.getNormalBounds(),
    maximized: mainWindow.isMaximized(),
  })
}

function scheduleSaveBounds(): void {
  if (!settingsStore.get('rememberWindowBounds')) return
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer)
  saveBoundsTimer = setTimeout(() => {
    saveBoundsTimer = null
    saveBoundsNow()
  }, 300)
}

function createWindow(): void {
  const shouldRemember = settingsStore.get('rememberWindowBounds')
  const saved = shouldRemember ? settingsStore.getWindowBounds() : null
  const shouldMaximize = saved?.maximized ?? false

  let winX: number | undefined
  let winY: number | undefined
  let winW = 1200
  let winH = 800

  if (saved) {
    const clamped = clampBoundsToScreen(saved)
    winX = clamped.x
    winY = clamped.y
    winW = clamped.width
    winH = clamped.height
  }

  mainWindow = new BrowserWindow({
    x: winX,
    y: winY,
    width: winW,
    height: winH,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    titleBarStyle: 'hidden',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow.on('ready-to-show', () => {
    // Start minimized: stay hidden in the tray; flushShellPaths still surfaces
    // the window when launched via the Explorer context menu.
    if (!settingsStore.get('startMinimized')) {
      if (shouldMaximize) mainWindow!.maximize()
      mainWindow!.show()
    }
    shellWindowReady = true
    flushShellPaths()
  })

  mainWindow.on('resize',    scheduleSaveBounds)
  mainWindow.on('move',      scheduleSaveBounds)
  mainWindow.on('maximize',  scheduleSaveBounds)
  mainWindow.on('unmaximize', scheduleSaveBounds)

  mainWindow.on('close', (e) => {
    if (isQuitting) return
    saveBoundsNow()
    if (settingsStore.get('closeButtonAction') === 'quit') {
      isQuitting = true
      app.quit()
      return
    }
    e.preventDefault()
    mainWindow!.hide()
    showTrayHintOnce()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.on('second-instance', (_event, argv) => {
  const paths = extractShellPaths(argv)
  if (paths.length > 0) {
    queueShellPaths(paths)
  } else if (mainWindow) {
    mainWindow.show()
    mainWindow.focus()
  }
})

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.devhub')
  queueShellPaths(extractShellPaths(process.argv))

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const userDataPath = app.getPath('userData')
  settingsStore.loadSettings(join(userDataPath, 'devhub-settings.json'))

  // Sync explorer context-menu state from the real registry on every launch.
  // The NSIS installer writes the key unconditionally on install/reinstall, so
  // we read the actual state rather than trusting the stored boolean.
  const actualContextMenu = readShellVerbState()
  if (actualContextMenu !== settingsStore.get('explorerContextMenu')) {
    settingsStore.set('explorerContextMenu', actualContextMenu)
  }

  // Sync launch-on-login from the OS — the user may have disabled it via Task
  // Manager. Packaged builds only: in dev the login item would be electron.exe.
  if (app.isPackaged) {
    const actualLogin = app.getLoginItemSettings().openAtLogin
    if (actualLogin !== settingsStore.get('launchOnLogin')) {
      settingsStore.set('launchOnLogin', actualLogin)
    }
  }

  const dbPath = join(userDataPath, 'devhub.db')
  initDatabase(dbPath)
  initDataBroadcaster()
  // First-run only: seed the tutorial workspace + demo folder BEFORE the watcher
  // starts, so the watcher's ignoreInitial suppresses the bundled files (their
  // cards are seeded directly) while later user-dropped files still fire.
  seedTutorialIfFirstRun()
  checkMissingFiles()
  setImmediate(() => backfillFileIds())
  setImmediate(() => pathTrackerService.init())

  console.log('[Watcher] Starting watcher service')
  watcherService.start()

  registerContextMenuHandlers()
  registerWatcherHandlers()
  registerProjectHandlers()
  registerResourceHandlers()
  registerTagHandlers()
  registerSearchHandlers()
  registerSettingsHandlers()
  registerTypeHandlers()
  registerNavigationHandlers()

  ipcMain.on('window:setBackground', (_event, color: string) => {
    mainWindow?.setBackgroundColor(color)
  })
  ipcMain.on('window:minimize', () => {
    if (!mainWindow) return
    if (settingsStore.get('minimizeButtonAction') === 'taskbar') {
      mainWindow.minimize()
    } else {
      mainWindow.hide()
      showTrayHintOnce()
    }
  })
  ipcMain.on('window:maximize', () => {
    if (mainWindow?.isMaximized()) mainWindow.unmaximize()
    else mainWindow?.maximize()
  })
  ipcMain.on('window:close', () => mainWindow?.close())

  ipcMain.handle('clipboard:write', (_, text: string) => clipboard.writeText(text))
  ipcMain.handle('shell:openPath', async (_, p) => {
    if (!fs.existsSync(p)) return { error: `File not found: ${p}` }
    const result = await shell.openPath(p)
    return result ? { error: result } : { success: true }
  })
  ipcMain.handle('shell:showInFolder', (_, p) => {
    if (!fs.existsSync(p)) return { error: `File not found: ${p}` }
    shell.showItemInFolder(p)
    return { success: true }
  })
  ipcMain.handle('shell:openExternal', async (_, url) => {
    try {
      await shell.openExternal(url)
      return { success: true }
    } catch (e) {
      return { error: String(e) }
    }
  })

  ipcMain.handle('dialog:selectFolder', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })
  ipcMain.handle('dialog:selectFile', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'] })
    return result.canceled ? null : result.filePaths[0]
  })

  createWindow()
  createOverlayWindow()

  if (mainWindow) {
    tray = createTray(mainWindow)
    setMainWindow(mainWindow)
    mainWindow.on('maximize', () => mainWindow!.webContents.send('window:maximized'))
    mainWindow.on('unmaximize', () => mainWindow!.webContents.send('window:unmaximized'))
  }

  globalShortcut.register(settingsStore.get('hotkey'), showOverlay)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => { isQuitting = true })

app.on('will-quit', () => {
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer)
  if (mainWindow && !mainWindow.isDestroyed() && settingsStore.get('rememberWindowBounds')) {
    settingsStore.saveWindowBounds({
      ...mainWindow.getNormalBounds(),
      maximized: mainWindow.isMaximized(),
    })
  }
  watcherService.stop()
  pathTrackerService.stop()
  globalShortcut.unregisterAll()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
