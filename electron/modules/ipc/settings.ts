import { app, ipcMain, dialog, globalShortcut, BrowserWindow } from 'electron'
import { writeFileSync } from 'fs'
import { exportAllData, importAllData } from '../database'
import { showOverlay } from '../overlay'
import * as settingsStore from '../settingsStore'
import { registerShellVerb, unregisterShellVerb } from '../shellVerb'
import { getTutorialStatus, restoreTutorial, deleteTutorialAssets } from '../tutorial'
import type { Settings } from '../../../src/types/settings'
import { DEFAULTS } from '../../../src/types/settings'

export function registerSettingsHandlers(): void {
  // Broadcast every settings change to all renderer windows
  settingsStore.onChange((settings) => {
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('settings:changed', settings)
    })
  })

  // ── Synchronous boot reads (used by preload sendSync) ─────────────────
  ipcMain.on('settings:getAll', (event) => {
    event.returnValue = settingsStore.getAll()
  })

  ipcMain.on('settings:needsMigration', (event) => {
    event.returnValue = settingsStore.needsV1Migration()
  })

  ipcMain.on('settings:applyMigration', (event, patch: Partial<Settings>) => {
    settingsStore.applyMigration(patch)
    event.returnValue = settingsStore.getAll()
  })

  // ── Async update (renderer → main) ───────────────────────────────────
  ipcMain.handle('settings:update', async (_event, key: string, value: unknown) => {
    if (!(key in DEFAULTS) || typeof value !== typeof DEFAULTS[key as keyof Settings]) {
      throw new Error(`Invalid setting update: ${key}`)
    }
    if (key === 'hotkey') {
      globalShortcut.unregisterAll()
      const registered = globalShortcut.register(value as string, showOverlay)
      if (!registered) {
        // Re-register the previous hotkey and surface the error to the renderer
        globalShortcut.register(settingsStore.get('hotkey'), showOverlay)
        throw new Error('Failed to register hotkey — it may be in use by another application')
      }
    }
    if (key === 'launchOnLogin' && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: value as boolean })
    }
    if (key === 'explorerContextMenu') {
      if (value) registerShellVerb()
      else unregisterShellVerb()
    }
    settingsStore.set(key as keyof Settings, value as Settings[keyof Settings])
  })

  // ── Reset all settings to factory defaults ───────────────────────────
  ipcMain.handle('settings:resetAll', async () => {
    globalShortcut.unregisterAll()
    globalShortcut.register(DEFAULTS.hotkey, showOverlay)
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: false })
    if (settingsStore.get('explorerContextMenu')) unregisterShellVerb()
    settingsStore.setAll({ ...DEFAULTS })
  })

  // ── App info (read-only) ─────────────────────────────────────────────
  ipcMain.handle('app:getDataPath', () => app.getPath('userData'))
  ipcMain.handle('app:getVersion', () => app.getVersion())

  // ── Onboarding tutorial ──────────────────────────────────────────────
  ipcMain.handle('tutorial:getStatus', () => getTutorialStatus())
  ipcMain.handle('tutorial:restore', () => restoreTutorial())
  ipcMain.handle('tutorial:deleteAll', (_event, opts: { deleteFolder?: boolean }) =>
    deleteTutorialAssets(opts ?? {}))

  // ── Data export / import ─────────────────────────────────────────────
  ipcMain.handle('settings:exportData', async () => {
    const data = exportAllData()
    const date = new Date().toISOString().slice(0, 10)
    const { filePath, canceled } = await dialog.showSaveDialog({
      defaultPath: `devhub-backup-${date}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (!canceled && filePath) {
      writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8')
      return { success: true }
    }
    return { success: false }
  })

  ipcMain.handle('settings:importData', (_event, jsonString: string) => {
    try {
      importAllData(JSON.parse(jsonString))
    } catch (e) {
      // Unparseable JSON or a non-backup payload: importAllData validates before
      // any destructive write, so the DB is untouched. Surface a failure shape
      // rather than letting an uncaught error reject the channel.
      return { success: false, error: e instanceof Error ? e.message : String(e) }
    }
    // Mass change = reload, not events (importAllData runs under
    // suppressDataEvents): every window restarts on the imported dataset,
    // including the overlay — which a renderer-side reload could never reach
    setImmediate(() => {
      for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed()) w.webContents.reload()
      }
    })
    return { success: true }
  })
}
