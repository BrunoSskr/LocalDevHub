import { ipcMain } from 'electron'
import {
  getProjects, getProjectById, createProject, updateProject, deleteProject,
  getGroupNames, getAllProjectTagNames, setProjectTags,
  getGroups, createGroup, renameGroup, deleteGroup, reorderGroups,
  toggleProjectFavourite, getFavouriteProjects, reorderProjectsInGroup,
  getGroupTags, setGroupTags, getAllGroupTagNames,
} from '../database'

export function registerProjectHandlers(): void {
  ipcMain.handle('projects:getAll', () => getProjects())
  ipcMain.handle('projects:getById', (_, id) => getProjectById(id))
  ipcMain.handle('projects:create', (_, data) => createProject(data))
  ipcMain.handle('projects:update', (_, id, data) => updateProject(id, data))
  ipcMain.handle('projects:delete', (_, id) => deleteProject(id))
  ipcMain.handle('projects:getGroupNames', () => getGroupNames())
  ipcMain.handle('projects:getAllProjectTagNames', () => getAllProjectTagNames())
  ipcMain.handle('projects:setTags', (_, projectId, tags) => setProjectTags(projectId, tags))
  ipcMain.handle('projects:getGroups', () => getGroups())
  ipcMain.handle('projects:createGroup', (_, name) => createGroup(name))
  ipcMain.handle('projects:renameGroup', (_, id, newName) => renameGroup(id, newName))
  ipcMain.handle('projects:deleteGroup', (_, id, deleteProjects) => deleteGroup(id, deleteProjects))
  ipcMain.handle('projects:toggleFavourite', (_, id) => toggleProjectFavourite(id))
  ipcMain.handle('projects:getFavourites', () => getFavouriteProjects())
  ipcMain.handle('projects:reorderGroups', (_, orderedIds) => reorderGroups(orderedIds))
  ipcMain.handle('projects:reorderInGroup', (_, projectIds) => reorderProjectsInGroup(projectIds))
  ipcMain.handle('groups:getTags', (_, groupId) => getGroupTags(groupId))
  ipcMain.handle('groups:setTags', (_, groupId, tags) => setGroupTags(groupId, tags))
  ipcMain.handle('groups:getAllTagNames', () => getAllGroupTagNames())
}
