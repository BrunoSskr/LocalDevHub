import { ipcMain, dialog } from 'electron'
import {
  getAllWatchFolders,
  createWatchFolder,
  updateWatchFolder,
  deleteWatchFolder,
  getWatchFolderAssignments,
  assignFolderToProject,
  updateFolderAssignment,
  unassignFolderFromProject,
  getWatcherEvents,
  getWatcherEventsByFolder,
  getWatcherUnreadCount,
  getGlobalIgnore,
  addGlobalIgnore,
  removeGlobalIgnore,
} from '../database'
import { watcherService, dryRunWatcherFile } from '../watcher'

export function registerWatcherHandlers(): void {
  // ── Watch folders CRUD ────────────────────────────────────────────────────

  ipcMain.handle('watchFolders:getAll', () => getAllWatchFolders())

  ipcMain.handle('watchFolders:create', (_event, data: { path: string; label: string; extensions: string[]; blacklist: string[]; depth: number }) => {
    const folder = createWatchFolder(data)
    watcherService.addFolder(folder)
    return folder
  })

  ipcMain.handle('watchFolders:update', (_event, id: string, data: Parameters<typeof updateWatchFolder>[1]) => {
    const folder = updateWatchFolder(id, data)
    watcherService.restartFolder(id)
    return folder
  })

  ipcMain.handle('watchFolders:delete', (_event, id: string) => {
    watcherService.removeFolder(id)
    deleteWatchFolder(id)
  })

  ipcMain.handle('watchFolders:openPicker', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })

  // ── Assignments ───────────────────────────────────────────────────────────

  ipcMain.handle('watchFolders:getAssignments', (_event, folderId: string) =>
    getWatchFolderAssignments(folderId),
  )

  ipcMain.handle('watchFolders:assign', (_event, folderId: string, projectId: string, defaultTags: string[]) =>
    assignFolderToProject(folderId, projectId, defaultTags),
  )

  ipcMain.handle('watchFolders:updateAssignment', (_event, id: string, data: Parameters<typeof updateFolderAssignment>[1]) =>
    updateFolderAssignment(id, data),
  )

  ipcMain.handle('watchFolders:unassign', (_event, folderId: string, projectId: string) =>
    unassignFolderFromProject(folderId, projectId),
  )

  // ── Dry run ───────────────────────────────────────────────────────────────

  ipcMain.handle('watcher:dryRun', (_event, folderId: string, fileName: string) =>
    dryRunWatcherFile(folderId, fileName),
  )

  // ── Event log ─────────────────────────────────────────────────────────────

  ipcMain.handle('watcherEvents:getAll', (_event, opts?: { limit?: number; offset?: number }) =>
    getWatcherEvents(opts),
  )

  ipcMain.handle('watcherEvents:getByFolder', (_event, folderId: string, opts?: { limit?: number; offset?: number }) =>
    getWatcherEventsByFolder(folderId, opts),
  )

  ipcMain.handle('watcherEvents:getUnreadCount', (_event, since: number) =>
    getWatcherUnreadCount(since),
  )

  // ── Global ignore (still available for settings UI) ───────────────────────

  ipcMain.handle('watcher:getGlobalIgnore', () => getGlobalIgnore())

  ipcMain.handle('watcher:addGlobalIgnore', (_event, pattern: string) =>
    addGlobalIgnore(pattern),
  )

  ipcMain.handle('watcher:removeGlobalIgnore', (_event, id: string) =>
    removeGlobalIgnore(id),
  )
}
