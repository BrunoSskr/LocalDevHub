import { ipcMain } from 'electron'
import {
  getResourceTypes,
  getResourceTypeById,
  createResourceType,
  updateResourceType,
  deleteResourceType,
  deleteResourcesByType,
  getResourceCountByType,
  reorderTypes,
  getProjectTypeAutoTags,
  setProjectTypeAutoTags,
} from '../database'

export function registerTypeHandlers(): void {
  ipcMain.handle('resourceTypes:getAll', () => getResourceTypes())
  ipcMain.handle('resourceTypes:getById', (_, id: string) => getResourceTypeById(id))
  ipcMain.handle('resourceTypes:create', (_, data) => createResourceType(data))
  ipcMain.handle('resourceTypes:update', (_, id: string, data) => updateResourceType(id, data))
  ipcMain.handle('resourceTypes:delete', (_, id: string) => deleteResourceType(id))
  ipcMain.handle('resourceTypes:deleteByType', (_, typeId: string) => deleteResourcesByType(typeId))
  ipcMain.handle('resourceTypes:getCount', (_, typeId: string) => getResourceCountByType(typeId))
  ipcMain.handle('resourceTypes:reorder', (_, orderedIds: string[]) => reorderTypes(orderedIds))
  ipcMain.handle('resourceTypes:getProjectAutoTags', (_, projectId: string, typeId: string) =>
    getProjectTypeAutoTags(projectId, typeId))
  ipcMain.handle('resourceTypes:setProjectAutoTags', (_, projectId: string, typeId: string, tags: string[]) =>
    setProjectTypeAutoTags(projectId, typeId, tags))
}
