import type { Settings } from './settings'
import type { DataChangedBatch } from './dataEvents'

export type { Settings }

export type OverlayNavTarget =
  | { kind: 'resource'; projectId: string; resourceId: string }
  | { kind: 'project'; projectId: string }
  | { kind: 'group'; groupId: string }
  | { kind: 'tag-category' }

import type {
  Project,
  Resource,
  Tag,
  TagWithCount,
  TagCategory,
  TagWithCountAndCategory,
  TagStats,
  MultiResourceTagStats,
  ProjectTagNestedTags,
  ProjectTagCategory,
  ProjectTagEntry,
  ProjectTagStats,
  GroupTagNestedTags,
  GroupTagCategory,
  GroupTagEntry,
  GroupTagStats,
  WatchFolder,
  ProjectWatchFolder,
  WatcherEvent,
  WatcherDryRunResult,
  GlobalIgnoreEntry,
  GroupRecord,
  CreateProjectInput,
  UpdateProjectInput,
  CreateResourceInput,
  UpdateResourceInput,
  CreateTypeInput,
  UpdateTypeInput,
  ResourceTypeDefinition,
  SearchFilters,
} from './index'

export interface ElectronAPI {
  getProjects: () => Promise<Project[]>
  getProjectById: (id: string) => Promise<Project | null>
  createProject: (data: CreateProjectInput) => Promise<Project>
  updateProject: (id: string, data: UpdateProjectInput) => Promise<Project>
  deleteProject: (id: string) => Promise<void>
  getGroupNames: () => Promise<string[]>
  getAllProjectTagNames: () => Promise<string[]>
  setProjectTags: (projectId: string, tags: string[]) => Promise<void>
  toggleProjectFavourite: (id: string) => Promise<Project>
  getFavouriteProjects: () => Promise<Project[]>
  getGroups: () => Promise<GroupRecord[]>
  getGroupTags: (groupId: string) => Promise<string[]>
  setGroupTags: (groupId: string, tags: string[]) => Promise<void>
  getAllGroupTagNames: () => Promise<string[]>
  getResourcesByGroup: (groupId: string) => Promise<Resource[]>
  getAttentionItemsByGroup: (groupId: string) => Promise<Resource[]>
  getRecentResourcesByGroup: (groupId: string) => Promise<Resource[]>
  createGroup: (name: string) => Promise<GroupRecord>
  renameGroup: (id: string, newName: string) => Promise<void>
  deleteGroup: (id: string, deleteProjects?: boolean) => Promise<void>
  reorderGroups: (orderedIds: string[]) => Promise<void>
  reorderProjectsInGroup: (projectIds: string[]) => Promise<void>
  getResourcesByProject: (projectId: string) => Promise<Resource[]>
  getResourceById: (id: string) => Promise<Resource | null>
  createResource: (data: CreateResourceInput) => Promise<Resource>
  updateResource: (id: string, data: UpdateResourceInput) => Promise<Resource>
  deleteResource: (id: string) => Promise<void>
  touchResource: (id: string) => Promise<void>
  togglePin: (id: string) => Promise<Resource>
  toggleFavourite: (id: string) => Promise<Resource>
  getFavouritesByProject: (projectId: string) => Promise<Resource[]>
  reorderResources: (projectId: string, typeId: string, orderedIds: string[]) => Promise<void>
  getAllTags: () => Promise<Tag[]>
  getTagsInUse: () => Promise<Tag[]>
  getAllTagsWithCounts: () => Promise<TagWithCount[]>
  getAllTagsWithCategories: () => Promise<TagWithCountAndCategory[]>
  setResourceTags: (resourceId: string, tagNames: string[]) => Promise<void>
  renameTag: (id: string, newName: string) => Promise<void>
  deleteTag: (id: string) => Promise<void>
  getAllTagCategories: () => Promise<TagCategory[]>
  createTagCategory: (name: string) => Promise<TagCategory>
  renameTagCategory: (id: string, name: string) => Promise<void>
  deleteTagCategory: (id: string) => Promise<void>
  assignTagToCategory: (tagId: string, categoryId: string | null) => Promise<void>
  reorderTagCategories: (orderedIds: string[]) => Promise<void>
  getTagStatsForTag: (tagId: string) => Promise<TagStats>
  getMultiResourceTagStats: (tagIds: string[]) => Promise<MultiResourceTagStats>
  getAllProjectTagsWithCategories: () => Promise<ProjectTagEntry[]>
  renameProjectTag: (oldName: string, newName: string) => Promise<void>
  deleteProjectTag: (name: string) => Promise<void>
  getProjectTagStats: (tagName: string) => Promise<ProjectTagStats>
  getAllProjectTagCategories: () => Promise<ProjectTagCategory[]>
  createProjectTagCategory: (name: string) => Promise<ProjectTagCategory>
  renameProjectTagCategory: (id: string, name: string) => Promise<void>
  deleteProjectTagCategory: (id: string) => Promise<void>
  assignProjectTagToCategory: (tagName: string, categoryId: string | null) => Promise<void>
  reorderProjectTagCategories: (orderedIds: string[]) => Promise<void>
  getAllGroupTagsWithCategories: () => Promise<GroupTagEntry[]>
  renameGroupTag: (oldName: string, newName: string) => Promise<void>
  deleteGroupTag: (name: string) => Promise<void>
  getGroupTagStats: (tagName: string) => Promise<GroupTagStats>
  getResourceTagsForProjectTag: (tagName: string) => Promise<ProjectTagNestedTags[]>
  getTagsForGroupTag: (tagName: string) => Promise<GroupTagNestedTags[]>
  getAllGroupTagCategories: () => Promise<GroupTagCategory[]>
  createGroupTagCategory: (name: string) => Promise<GroupTagCategory>
  renameGroupTagCategory: (id: string, name: string) => Promise<void>
  deleteGroupTagCategory: (id: string) => Promise<void>
  assignGroupTagToCategory: (tagName: string, categoryId: string | null) => Promise<void>
  reorderGroupTagCategories: (orderedIds: string[]) => Promise<void>
  search: (query: string, filters: SearchFilters) => Promise<Resource[]>
  selectFolder: () => Promise<string | null>
  selectFile: () => Promise<string | null>
  showContextMenu: (payload:
    | { type: 'resource'; id: string; resourceType: string; copyFieldKey?: string; copyFieldLabel?: string }
    | { type: 'project'; id: string }
    | { type: 'sidebar-project'; id: string }
    | { type: 'sidebar-list-empty' }
    | { type: 'project-view-empty'; projectId: string; typeIds: string }
    | { type: 'type-group'; typeId: string; typeName: string; projectId: string; typeIds: string }
    | { type: 'group-view-empty' }
    | { type: 'group-header'; groupKey: string; groupName: string }
    | { type: 'group-project'; id: string }
    | { type: 'linked-path'; path: string; kind: 'file' | 'folder' }
    | { type: 'url-field'; url: string }
    | { type: 'watch-folder'; id: string }
  ) => void
  onContextMenuAction: (callback: (data: { action: string; id: string; extra?: Record<string, string> }) => void) => () => void
  copyToClipboard: (text: string) => Promise<void>
  hideOverlay: () => void
  openPath: (path: string) => Promise<{ success: true } | { error: string }>
  showInFolder: (path: string) => Promise<{ success: true } | { error: string }>
  openExternal: (url: string) => Promise<{ success: true } | { error: string }>
  getPathForFile: (file: File) => string

  getSuggestedTags: (projectId: string, extension?: string, type?: string) => Promise<string[]>

  // Global ignore (still used by watcher settings)
  getGlobalIgnore: () => Promise<GlobalIgnoreEntry[]>
  addGlobalIgnore: (pattern: string) => Promise<GlobalIgnoreEntry>
  removeGlobalIgnore: (id: string) => Promise<void>

  // Watch folders CRUD
  getWatchFolders: () => Promise<WatchFolder[]>
  createWatchFolder: (data: { path: string; label: string; extensions: string[]; blacklist: string[]; depth: number }) => Promise<WatchFolder>
  updateWatchFolder: (id: string, data: Partial<{ path: string; label: string; extensions: string[]; blacklist: string[]; depth: number; enabled: boolean; extensionTypes: Record<string, string>; defaultType: string | null }>) => Promise<WatchFolder>
  deleteWatchFolder: (id: string) => Promise<void>
  openFolderPicker: () => Promise<string | null>

  // Watch folder ↔ project assignments
  getWatchFolderAssignments: (folderId: string) => Promise<ProjectWatchFolder[]>
  assignFolderToProject: (folderId: string, projectId: string, defaultTags: string[]) => Promise<ProjectWatchFolder>
  updateFolderAssignment: (id: string, data: Partial<{ defaultTags: string[]; enabled: boolean; defaultType: string | null; extensionTypes: Record<string, string> }>) => Promise<void>
  unassignFolderFromProject: (folderId: string, projectId: string) => Promise<void>

  // Watcher dry run
  dryRunWatcherFile: (folderId: string, fileName: string) => Promise<WatcherDryRunResult | null>

  // Watcher event log
  getWatcherEvents: (opts?: { limit?: number; offset?: number }) => Promise<WatcherEvent[]>
  getWatcherEventsByFolder: (folderId: string, opts?: { limit?: number; offset?: number }) => Promise<WatcherEvent[]>
  getWatcherUnreadCount: (since: number) => Promise<number>

  // Watcher push events (main → renderer)
  onFileAdded: (
    cb: (data: { folderId: string; projectId: string; resourceId: string; filePath: string; fileName: string; extension: string; type: string }) => void,
  ) => () => void
  onFileMissing: (
    cb: (data: { folderId: string; projectId: string; resourceId: string; filePath: string; fileName: string }) => void,
  ) => () => void
  onFileMoved: (
    cb: (data: { folderId: string; projectId: string; resourceId: string; newPath: string; fileName: string }) => void,
  ) => () => void
  // App-wide data-change batches (main → every window); subscribed once per
  // window by src/utils/dataEvents.ts
  onDataChanged: (cb: (batch: DataChangedBatch) => void) => () => void

  // Resource types
  getResourceTypes: () => Promise<ResourceTypeDefinition[]>
  getResourceTypeById: (id: string) => Promise<ResourceTypeDefinition | null>
  createResourceType: (data: CreateTypeInput) => Promise<ResourceTypeDefinition>
  updateResourceType: (id: string, data: UpdateTypeInput) => Promise<ResourceTypeDefinition>
  deleteResourceType: (id: string) => Promise<void>
  deleteResourcesByType: (typeId: string) => Promise<void>
  getResourceCountByType: (typeId: string) => Promise<number>
  reorderTypes: (orderedIds: string[]) => Promise<void>
  getProjectTypeAutoTags: (projectId: string, typeId: string) => Promise<string[]>
  setProjectTypeAutoTags: (projectId: string, typeId: string, tags: string[]) => Promise<void>

  // Settings
  getAllSettings: () => Settings
  updateSetting: (key: string, value: unknown) => Promise<void>
  resetAllSettings: () => Promise<void>
  onSettingsChanged: (cb: (settings: Settings) => void) => () => void
  exportData: () => Promise<{ success: boolean }>
  importData: (jsonString: string) => Promise<{ success: boolean; error?: string }>
  getDataPath: () => Promise<string>
  getAppVersion: () => Promise<string>

  // Onboarding tutorial
  getTutorialStatus: () => Promise<{ present: boolean; folderPath: string | null }>
  restoreTutorial: () => Promise<{ present: boolean; folderPath: string | null }>
  deleteTutorialAssets: (opts: { deleteFolder?: boolean }) => Promise<{ present: boolean; folderPath: string | null }>

  // Window controls
  minimizeWindow: () => void
  maximizeWindow: () => void
  closeWindow: () => void
  setWindowBackground: (color: string) => void
  onWindowMaximized: (cb: () => void) => () => void
  onWindowUnmaximized: (cb: () => void) => () => void

  navigateTo: (target: OverlayNavTarget) => void
  onNavigateTo: (cb: (target: OverlayNavTarget) => void) => () => void

  // Shell context-menu "Edit in DevHub"
  onShellPaths: (cb: (data: { items: Array<{ path: string; fileId: string | null }> }) => void) => () => void
  findResourcesByShellPaths: (items: Array<{ path: string; fileId: string | null }>) => Promise<Array<{ path: string; resourceId: string | null }>>
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
