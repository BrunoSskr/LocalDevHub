import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Settings } from '../src/types/settings'
import type { DataChangedBatch } from '../src/types/dataEvents'
import type {
  CreateProjectInput,
  UpdateProjectInput,
  CreateResourceInput,
  UpdateResourceInput,
  CreateTypeInput,
  UpdateTypeInput,
  SearchFilters,
} from '../src/types/index'

// ── One-time migration from localStorage → settings store ────────────────────
// Runs synchronously in the preload so the boot snapshot is already migrated
// before the first React render.
;(function runMigrationIfNeeded() {
  const needed = ipcRenderer.sendSync('settings:needsMigration') as boolean
  if (!needed) return

  function readJson<T>(key: string): T | undefined {
    const raw = localStorage.getItem(key)
    if (raw === null) return undefined
    try { return JSON.parse(raw) as T } catch { return undefined }
  }

  const patch: Partial<Settings> = {}

  const hotkey = localStorage.getItem('devhub_hotkey')
  if (hotkey) patch.hotkey = hotkey

  const homeKey = localStorage.getItem('devhub_home_key')
  if (homeKey) patch.homeKey = homeKey

  const notifEnabled = readJson<boolean>('watcher.notifications.enabled')
  if (notifEnabled !== undefined) patch.watcherNotificationsEnabled = notifEnabled

  const showMissing = readJson<boolean>('watcher.notifications.showMissing')
  if (showMissing !== undefined) patch.watcherNotifyOnMissing = showMissing

  const showMoved = readJson<boolean>('watcher.notifications.showMoved')
  if (showMoved !== undefined) patch.watcherNotifyOnMove = showMoved

  const duration = readJson<number>('watcher.notifications.duration')
  if (duration !== undefined) patch.watcherNotificationDuration = duration

  ipcRenderer.sendSync('settings:applyMigration', patch)
})()

// ── Synchronous boot snapshot ─────────────────────────────────────────────────
// Used by renderer entry points to apply theme before first paint.
const _bootSettings: Settings = ipcRenderer.sendSync('settings:getAll')

contextBridge.exposeInMainWorld('electronAPI', {
  // Projects
  getProjects: () => ipcRenderer.invoke('projects:getAll'),
  getProjectById: (id: string) => ipcRenderer.invoke('projects:getById', id),
  createProject: (data: CreateProjectInput) => ipcRenderer.invoke('projects:create', data),
  updateProject: (id: string, data: UpdateProjectInput) => ipcRenderer.invoke('projects:update', id, data),
  deleteProject: (id: string) => ipcRenderer.invoke('projects:delete', id),
  getGroupNames: () => ipcRenderer.invoke('projects:getGroupNames'),
  getAllProjectTagNames: () => ipcRenderer.invoke('projects:getAllProjectTagNames'),
  setProjectTags: (projectId: string, tags: string[]) => ipcRenderer.invoke('projects:setTags', projectId, tags),
  getGroups: () => ipcRenderer.invoke('projects:getGroups'),
  createGroup: (name: string) => ipcRenderer.invoke('projects:createGroup', name),
  renameGroup: (id: string, newName: string) => ipcRenderer.invoke('projects:renameGroup', id, newName),
  deleteGroup: (id: string, deleteProjects?: boolean) => ipcRenderer.invoke('projects:deleteGroup', id, deleteProjects),
  reorderGroups: (orderedIds: string[]) => ipcRenderer.invoke('projects:reorderGroups', orderedIds),
  reorderProjectsInGroup: (projectIds: string[]) => ipcRenderer.invoke('projects:reorderInGroup', projectIds),
  toggleProjectFavourite: (id: string) => ipcRenderer.invoke('projects:toggleFavourite', id),
  getFavouriteProjects: () => ipcRenderer.invoke('projects:getFavourites'),
  getGroupTags: (groupId: string) => ipcRenderer.invoke('groups:getTags', groupId),
  setGroupTags: (groupId: string, tags: string[]) => ipcRenderer.invoke('groups:setTags', groupId, tags),
  getAllGroupTagNames: () => ipcRenderer.invoke('groups:getAllTagNames'),
  getResourcesByGroup: (groupId: string) => ipcRenderer.invoke('resources:getByGroup', groupId),
  getAttentionItemsByGroup: (groupId: string) => ipcRenderer.invoke('resources:getAttentionByGroup', groupId),
  getRecentResourcesByGroup: (groupId: string) => ipcRenderer.invoke('resources:getRecentByGroup', groupId),

  // Resources
  getResourcesByProject: (projectId: string) => ipcRenderer.invoke('resources:getByProject', projectId),
  getResourceById: (id: string) => ipcRenderer.invoke('resources:getById', id),
  createResource: (data: CreateResourceInput) => ipcRenderer.invoke('resources:create', data),
  updateResource: (id: string, data: UpdateResourceInput) => ipcRenderer.invoke('resources:update', id, data),
  deleteResource: (id: string) => ipcRenderer.invoke('resources:delete', id),
  touchResource: (id: string) => ipcRenderer.invoke('resources:touch', id),
  togglePin: (id: string) => ipcRenderer.invoke('resources:togglePin', id),
  toggleFavourite: (id: string) => ipcRenderer.invoke('resources:toggleFavourite', id),
  getFavouritesByProject: (projectId: string) => ipcRenderer.invoke('resources:getFavouritesByProject', projectId),
  reorderResources: (projectId: string, typeId: string, orderedIds: string[]) => ipcRenderer.invoke('resources:reorder', projectId, typeId, orderedIds),

  // Tags
  getAllTags: () => ipcRenderer.invoke('tags:getAll'),
  getTagsInUse: () => ipcRenderer.invoke('tags:getInUse'),
  getAllTagsWithCounts: () => ipcRenderer.invoke('tags:getAllWithCounts'),
  getAllTagsWithCategories: () => ipcRenderer.invoke('tags:getAllWithCategories'),
  setResourceTags: (resourceId: string, tagNames: string[]) =>
    ipcRenderer.invoke('tags:setForResource', resourceId, tagNames),
  renameTag: (id: string, newName: string) => ipcRenderer.invoke('tags:rename', id, newName),
  deleteTag: (id: string) => ipcRenderer.invoke('tags:delete', id),
  getAllTagCategories: () => ipcRenderer.invoke('tagCategories:getAll'),
  createTagCategory: (name: string) => ipcRenderer.invoke('tagCategories:create', name),
  renameTagCategory: (id: string, name: string) => ipcRenderer.invoke('tagCategories:rename', id, name),
  deleteTagCategory: (id: string) => ipcRenderer.invoke('tagCategories:delete', id),
  assignTagToCategory: (tagId: string, categoryId: string | null) => ipcRenderer.invoke('tagCategories:assignTag', tagId, categoryId),
  reorderTagCategories: (orderedIds: string[]) => ipcRenderer.invoke('tagCategories:reorder', orderedIds),
  getTagStatsForTag: (tagId: string) => ipcRenderer.invoke('tags:getStats', tagId),
  getMultiResourceTagStats: (tagIds: string[]) => ipcRenderer.invoke('tags:getMultiStats', tagIds),

  // Project tag categories
  getAllProjectTagsWithCategories: () => ipcRenderer.invoke('projectTags:getAllWithCategories'),
  renameProjectTag: (oldName: string, newName: string) => ipcRenderer.invoke('projectTags:rename', oldName, newName),
  deleteProjectTag: (name: string) => ipcRenderer.invoke('projectTags:delete', name),
  getProjectTagStats: (tagName: string) => ipcRenderer.invoke('projectTags:getStats', tagName),
  getAllProjectTagCategories: () => ipcRenderer.invoke('projectTagCategories:getAll'),
  createProjectTagCategory: (name: string) => ipcRenderer.invoke('projectTagCategories:create', name),
  renameProjectTagCategory: (id: string, name: string) => ipcRenderer.invoke('projectTagCategories:rename', id, name),
  deleteProjectTagCategory: (id: string) => ipcRenderer.invoke('projectTagCategories:delete', id),
  assignProjectTagToCategory: (tagName: string, categoryId: string | null) => ipcRenderer.invoke('projectTagCategories:assignTag', tagName, categoryId),
  reorderProjectTagCategories: (orderedIds: string[]) => ipcRenderer.invoke('projectTagCategories:reorder', orderedIds),

  // Group tag categories
  getAllGroupTagsWithCategories: () => ipcRenderer.invoke('groupTags:getAllWithCategories'),
  renameGroupTag: (oldName: string, newName: string) => ipcRenderer.invoke('groupTags:rename', oldName, newName),
  deleteGroupTag: (name: string) => ipcRenderer.invoke('groupTags:delete', name),
  getGroupTagStats: (tagName: string) => ipcRenderer.invoke('groupTags:getStats', tagName),
  getResourceTagsForProjectTag: (tagName: string) => ipcRenderer.invoke('projectTags:getNestedTags', tagName),
  getTagsForGroupTag: (tagName: string) => ipcRenderer.invoke('groupTags:getNestedTags', tagName),
  getAllGroupTagCategories: () => ipcRenderer.invoke('groupTagCategories:getAll'),
  createGroupTagCategory: (name: string) => ipcRenderer.invoke('groupTagCategories:create', name),
  renameGroupTagCategory: (id: string, name: string) => ipcRenderer.invoke('groupTagCategories:rename', id, name),
  deleteGroupTagCategory: (id: string) => ipcRenderer.invoke('groupTagCategories:delete', id),
  assignGroupTagToCategory: (tagName: string, categoryId: string | null) => ipcRenderer.invoke('groupTagCategories:assignTag', tagName, categoryId),
  reorderGroupTagCategories: (orderedIds: string[]) => ipcRenderer.invoke('groupTagCategories:reorder', orderedIds),

  // Search
  search: (query: string, filters: SearchFilters) => ipcRenderer.invoke('search:query', query, filters),

  // Dialogs
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),
  selectFile: () => ipcRenderer.invoke('dialog:selectFile'),

  // Context menus
  showContextMenu: (payload: Record<string, string | undefined>) =>
    ipcRenderer.send('contextmenu:show', payload),
  onContextMenuAction: (callback: (data: { action: string; id: string }) => void) => {
    const listener = (_: unknown, data: { action: string; id: string }) => callback(data)
    ipcRenderer.on('contextmenu:action', listener)
    return () => ipcRenderer.removeListener('contextmenu:action', listener)
  },

  // Clipboard
  copyToClipboard: (text: string) => ipcRenderer.invoke('clipboard:write', text),

  // Overlay + shell
  hideOverlay: () => ipcRenderer.send('overlay:hide'),
  openPath: (path: string) => ipcRenderer.invoke('shell:openPath', path),
  showInFolder: (path: string) => ipcRenderer.invoke('shell:showInFolder', path),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  // Electron 32+ removed File.path; resolve a dropped File's absolute path here
  // (preload has access to webUtils) and hand the plain string to the renderer.
  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  // Tag suggestions (used by ResourceForm)
  getSuggestedTags: (projectId: string, extension?: string, type?: string) =>
    ipcRenderer.invoke('tags:getSuggested', projectId, extension, type),

  // Global ignore
  getGlobalIgnore: () => ipcRenderer.invoke('watcher:getGlobalIgnore'),
  addGlobalIgnore: (pattern: string) => ipcRenderer.invoke('watcher:addGlobalIgnore', pattern),
  removeGlobalIgnore: (id: string) => ipcRenderer.invoke('watcher:removeGlobalIgnore', id),

  // Watch folders CRUD
  getWatchFolders: () => ipcRenderer.invoke('watchFolders:getAll'),
  createWatchFolder: (data: { path: string; label: string; extensions: string[]; blacklist: string[]; depth: number }) =>
    ipcRenderer.invoke('watchFolders:create', data),
  updateWatchFolder: (id: string, data: object) => ipcRenderer.invoke('watchFolders:update', id, data),
  deleteWatchFolder: (id: string) => ipcRenderer.invoke('watchFolders:delete', id),
  openFolderPicker: () => ipcRenderer.invoke('watchFolders:openPicker'),

  // Watch folder ↔ project assignments
  getWatchFolderAssignments: (folderId: string) => ipcRenderer.invoke('watchFolders:getAssignments', folderId),
  assignFolderToProject: (folderId: string, projectId: string, defaultTags: string[]) =>
    ipcRenderer.invoke('watchFolders:assign', folderId, projectId, defaultTags),
  updateFolderAssignment: (id: string, data: object) => ipcRenderer.invoke('watchFolders:updateAssignment', id, data),
  unassignFolderFromProject: (folderId: string, projectId: string) =>
    ipcRenderer.invoke('watchFolders:unassign', folderId, projectId),

  // Watcher dry run
  dryRunWatcherFile: (folderId: string, fileName: string) =>
    ipcRenderer.invoke('watcher:dryRun', folderId, fileName),

  // Watcher event log
  getWatcherEvents: (opts?: { limit?: number; offset?: number }) => ipcRenderer.invoke('watcherEvents:getAll', opts),
  getWatcherEventsByFolder: (folderId: string, opts?: { limit?: number; offset?: number }) =>
    ipcRenderer.invoke('watcherEvents:getByFolder', folderId, opts),
  getWatcherUnreadCount: (since: number) => ipcRenderer.invoke('watcherEvents:getUnreadCount', since),

  // Watcher push events (main → renderer)
  onFileAdded: (
    cb: (data: { folderId: string; projectId: string; resourceId: string; filePath: string; fileName: string; extension: string; type: string }) => void,
  ) => {
    const listener = (_: unknown, data: Parameters<typeof cb>[0]) => cb(data)
    ipcRenderer.on('watcher:fileAdded', listener)
    return () => ipcRenderer.removeListener('watcher:fileAdded', listener)
  },
  onFileMissing: (
    cb: (data: { folderId: string; projectId: string; resourceId: string; filePath: string; fileName: string }) => void,
  ) => {
    const listener = (_: unknown, data: Parameters<typeof cb>[0]) => cb(data)
    ipcRenderer.on('watcher:fileMissing', listener)
    return () => ipcRenderer.removeListener('watcher:fileMissing', listener)
  },
  onFileMoved: (
    cb: (data: { folderId: string; projectId: string; resourceId: string; newPath: string; fileName: string }) => void,
  ) => {
    const listener = (_: unknown, data: Parameters<typeof cb>[0]) => cb(data)
    ipcRenderer.on('watcher:fileMoved', listener)
    return () => ipcRenderer.removeListener('watcher:fileMoved', listener)
  },
  // App-wide data-change batches (main → every window). Subscribed once per
  // window by src/utils/dataEvents.ts — components never listen directly.
  // (The old per-concern channels 'paths:updated' and 'watcher:startupCheckDone'
  // are retired; resource updates flow through data:changed.)
  onDataChanged: (cb: (batch: DataChangedBatch) => void) => {
    const listener = (_: unknown, batch: DataChangedBatch) => cb(batch)
    ipcRenderer.on('data:changed', listener)
    return () => ipcRenderer.removeListener('data:changed', listener)
  },

  // Resource types
  getResourceTypes: () => ipcRenderer.invoke('resourceTypes:getAll'),
  getResourceTypeById: (id: string) => ipcRenderer.invoke('resourceTypes:getById', id),
  createResourceType: (data: CreateTypeInput) => ipcRenderer.invoke('resourceTypes:create', data),
  updateResourceType: (id: string, data: UpdateTypeInput) => ipcRenderer.invoke('resourceTypes:update', id, data),
  deleteResourceType: (id: string) => ipcRenderer.invoke('resourceTypes:delete', id),
  deleteResourcesByType: (typeId: string) => ipcRenderer.invoke('resourceTypes:deleteByType', typeId),
  getResourceCountByType: (typeId: string) => ipcRenderer.invoke('resourceTypes:getCount', typeId),
  reorderTypes: (orderedIds: string[]) => ipcRenderer.invoke('resourceTypes:reorder', orderedIds),
  getProjectTypeAutoTags: (projectId: string, typeId: string) =>
    ipcRenderer.invoke('resourceTypes:getProjectAutoTags', projectId, typeId),
  setProjectTypeAutoTags: (projectId: string, typeId: string, tags: string[]) =>
    ipcRenderer.invoke('resourceTypes:setProjectAutoTags', projectId, typeId, tags),

  // Settings
  getAllSettings: (): Settings => _bootSettings,
  updateSetting: (key: string, value: unknown) => ipcRenderer.invoke('settings:update', key, value),
  resetAllSettings: () => ipcRenderer.invoke('settings:resetAll'),
  onSettingsChanged: (cb: (settings: Settings) => void) => {
    const listener = (_: unknown, s: Settings) => cb(s)
    ipcRenderer.on('settings:changed', listener)
    return () => ipcRenderer.removeListener('settings:changed', listener)
  },
  exportData: () => ipcRenderer.invoke('settings:exportData'),
  importData: (jsonString: string) => ipcRenderer.invoke('settings:importData', jsonString),
  getDataPath: () => ipcRenderer.invoke('app:getDataPath'),
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),

  // Onboarding tutorial
  getTutorialStatus: () => ipcRenderer.invoke('tutorial:getStatus'),
  restoreTutorial: () => ipcRenderer.invoke('tutorial:restore'),
  deleteTutorialAssets: (opts: { deleteFolder?: boolean }) =>
    ipcRenderer.invoke('tutorial:deleteAll', opts),

  // Window controls
  setWindowBackground: (color: string) => ipcRenderer.send('window:setBackground', color),
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  maximizeWindow: () => ipcRenderer.send('window:maximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  onWindowMaximized: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on('window:maximized', listener)
    return () => ipcRenderer.removeListener('window:maximized', listener)
  },
  onWindowUnmaximized: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on('window:unmaximized', listener)
    return () => ipcRenderer.removeListener('window:unmaximized', listener)
  },

  navigateTo: (target: unknown) => ipcRenderer.invoke('app:navigateTo', target),
  onNavigateTo: (cb: (target: unknown) => void) => {
    const listener = (_: unknown, target: unknown) => cb(target)
    ipcRenderer.on('app:navigateTo', listener)
    return () => ipcRenderer.removeListener('app:navigateTo', listener)
  },

  // Shell context-menu "Edit in DevHub" paths arriving from Explorer
  onShellPaths: (cb: (data: { items: Array<{ path: string; fileId: string | null }> }) => void) => {
    const listener = (_: unknown, data: Parameters<typeof cb>[0]) => cb(data)
    ipcRenderer.on('app:shellPaths', listener)
    return () => ipcRenderer.removeListener('app:shellPaths', listener)
  },
  findResourcesByShellPaths: (items: Array<{ path: string; fileId: string | null }>) =>
    ipcRenderer.invoke('resources:findByShellPaths', items),
})
