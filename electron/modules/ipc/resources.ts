import { ipcMain } from 'electron'
import {
  getResourcesByProject,
  getResourceById,
  updateResource,
  deleteResource,
  touchResource,
  togglePin,
  toggleFavourite,
  getFavouritesByProject,
  getResourceTypeById,
  reorderResources,
  getResourcesByGroup,
  getAttentionItemsByGroup,
  getRecentResourcesByGroup,
  setResourceTags,
  getTagsByResource,
  findResourceIdsByShellPaths,
} from '../database'
import { createResourceWithSideEffects } from '../resourceService'
import { pathTrackerService, extractPathsFromResource } from '../pathTracker'
import * as settingsStore from '../settingsStore'

function applyAutoTags(resourceId: string, _typeId: string, newAutoTags: string[]): void {
  if (!newAutoTags.length) return
  const existing = getTagsByResource(resourceId).map((t) => t.name)
  const merged = [...new Set([...existing, ...newAutoTags])]
  if (merged.length !== existing.length) {
    setResourceTags(resourceId, merged)
  }
}

export function registerResourceHandlers(): void {
  ipcMain.handle('resources:getByProject', (_, projectId) => getResourcesByProject(projectId))
  ipcMain.handle('resources:getById', (_, id) => getResourceById(id))

  ipcMain.handle('resources:create', (_, data) => createResourceWithSideEffects(data))

  ipcMain.handle('resources:update', (_, id, data) => {
    const prevResource = getResourceById(id)
    const typeChanged = data.type !== undefined && data.type !== prevResource?.type
    const resource = updateResource(id, data)
    const typeDef = getResourceTypeById(resource.type) ?? undefined
    const entries = extractPathsFromResource(resource.content, resource.extra, typeDef)
    for (const { fieldRef, path } of entries) {
      pathTrackerService.addPath(resource.id, fieldRef, path)
    }
    if (typeChanged && typeDef?.autoTags?.length) {
      applyAutoTags(resource.id, resource.type, typeDef.autoTags)
    }
    return getResourceById(resource.id)!
  })

  ipcMain.handle('resources:delete', (_, id) => deleteResource(id))
  ipcMain.handle('resources:touch', (_, id) => touchResource(id))
  ipcMain.handle('resources:togglePin', (_, id) => togglePin(id))
  ipcMain.handle('resources:toggleFavourite', (_, id) => toggleFavourite(id))
  ipcMain.handle('resources:getFavouritesByProject', (_, projectId) => getFavouritesByProject(projectId))
  ipcMain.handle('resources:reorder', (_, projectId, typeId, orderedIds) => reorderResources(projectId, typeId, orderedIds))
  ipcMain.handle('resources:getByGroup', (_, groupId) => getResourcesByGroup(groupId))
  ipcMain.handle('resources:getAttentionByGroup', (_, groupId) => getAttentionItemsByGroup(groupId))
  ipcMain.handle('resources:getRecentByGroup', (_, groupId) =>
    getRecentResourcesByGroup(groupId, settingsStore.get('recentItemsCount')))
  ipcMain.handle('resources:findByShellPaths', (_, items: Array<{ path: string; fileId: string | null }>) =>
    findResourceIdsByShellPaths(items),
  )
}
