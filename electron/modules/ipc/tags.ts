import { ipcMain } from 'electron'
import {
  getAllTags,
  getAllTagsWithCounts,
  getTagsInUse,
  setResourceTags,
  getSuggestedTags,
  renameTag,
  deleteTag,
  getAllTagCategories,
  createTagCategory,
  renameTagCategory,
  deleteTagCategory,
  assignTagToCategory,
  reorderTagCategories,
  getAllTagsWithCategories,
  getTagStats,
  getMultiResourceTagStats,
  getAllProjectTagsWithCategories,
  getAllProjectTagCategories,
  createProjectTagCategory,
  reorderProjectTagCategories,
  renameProjectTagCategory,
  deleteProjectTagCategory,
  assignProjectTagToCategory,
  renameProjectTag,
  deleteProjectTag,
  getProjectTagStats,
  getAllGroupTagsWithCategories,
  getAllGroupTagCategories,
  createGroupTagCategory,
  reorderGroupTagCategories,
  renameGroupTagCategory,
  deleteGroupTagCategory,
  assignGroupTagToCategory,
  renameGroupTag,
  deleteGroupTag,
  getGroupTagStats,
  getResourceTagsForProjectTag,
  getTagsForGroupTag,
} from '../database'
import type { ResourceType } from '../../../src/types/index'

export function registerTagHandlers(): void {
  ipcMain.handle('tags:getAll', () => getAllTags())
  ipcMain.handle('tags:getInUse', () => getTagsInUse())
  ipcMain.handle('tags:getAllWithCounts', () => getAllTagsWithCounts())
  ipcMain.handle('tags:getAllWithCategories', () => getAllTagsWithCategories())
  ipcMain.handle('tags:setForResource', (_, resourceId, tagNames) => setResourceTags(resourceId, tagNames))
  ipcMain.handle('tags:getSuggested', (_, projectId: string, extension?: string, type?: string) => getSuggestedTags(projectId, extension, type as ResourceType | undefined))
  ipcMain.handle('tags:rename', (_, id: string, newName: string) => renameTag(id, newName))
  ipcMain.handle('tags:delete', (_, id: string) => deleteTag(id))

  ipcMain.handle('tagCategories:getAll', () => getAllTagCategories())
  ipcMain.handle('tagCategories:create', (_, name: string) => createTagCategory(name))
  ipcMain.handle('tagCategories:rename', (_, id: string, name: string) => renameTagCategory(id, name))
  ipcMain.handle('tagCategories:delete', (_, id: string) => deleteTagCategory(id))
  ipcMain.handle('tagCategories:assignTag', (_, tagId: string, categoryId: string | null) => assignTagToCategory(tagId, categoryId))
  ipcMain.handle('tagCategories:reorder', (_, orderedIds: string[]) => reorderTagCategories(orderedIds))
  ipcMain.handle('tags:getStats', (_, tagId: string) => getTagStats(tagId))
  ipcMain.handle('tags:getMultiStats', (_, tagIds: string[]) => getMultiResourceTagStats(tagIds))

  // Project tag categories
  ipcMain.handle('projectTags:getAllWithCategories', () => getAllProjectTagsWithCategories())
  ipcMain.handle('projectTags:rename', (_, oldName: string, newName: string) => renameProjectTag(oldName, newName))
  ipcMain.handle('projectTags:delete', (_, name: string) => deleteProjectTag(name))
  ipcMain.handle('projectTags:getStats', (_, tagName: string) => getProjectTagStats(tagName))
  ipcMain.handle('projectTagCategories:getAll', () => getAllProjectTagCategories())
  ipcMain.handle('projectTagCategories:create', (_, name: string) => createProjectTagCategory(name))
  ipcMain.handle('projectTagCategories:rename', (_, id: string, name: string) => renameProjectTagCategory(id, name))
  ipcMain.handle('projectTagCategories:delete', (_, id: string) => deleteProjectTagCategory(id))
  ipcMain.handle('projectTagCategories:assignTag', (_, tagName: string, categoryId: string | null) => assignProjectTagToCategory(tagName, categoryId))
  ipcMain.handle('projectTagCategories:reorder', (_, orderedIds: string[]) => reorderProjectTagCategories(orderedIds))

  // Group tag categories
  ipcMain.handle('groupTags:getAllWithCategories', () => getAllGroupTagsWithCategories())
  ipcMain.handle('groupTags:rename', (_, oldName: string, newName: string) => renameGroupTag(oldName, newName))
  ipcMain.handle('groupTags:delete', (_, name: string) => deleteGroupTag(name))
  ipcMain.handle('groupTags:getStats', (_, tagName: string) => getGroupTagStats(tagName))
  ipcMain.handle('projectTags:getNestedTags', (_, tagName: string) => getResourceTagsForProjectTag(tagName))
  ipcMain.handle('groupTags:getNestedTags', (_, tagName: string) => getTagsForGroupTag(tagName))
  ipcMain.handle('groupTagCategories:getAll', () => getAllGroupTagCategories())
  ipcMain.handle('groupTagCategories:create', (_, name: string) => createGroupTagCategory(name))
  ipcMain.handle('groupTagCategories:rename', (_, id: string, name: string) => renameGroupTagCategory(id, name))
  ipcMain.handle('groupTagCategories:delete', (_, id: string) => deleteGroupTagCategory(id))
  ipcMain.handle('groupTagCategories:assignTag', (_, tagName: string, categoryId: string | null) => assignGroupTagToCategory(tagName, categoryId))
  ipcMain.handle('groupTagCategories:reorder', (_, orderedIds: string[]) => reorderGroupTagCategories(orderedIds))
}
