export type ResourceType = string

export interface TypeField {
  id: string
  name: string
  key: string
  type: 'text' | 'textarea' | 'path' | 'url' | 'linked_files' | 'linked_resources'
  required: boolean
  deletable: boolean
  hidden?: boolean
  renderMarkdown?: boolean
}

export interface ResourceTypeDefinition {
  id: string
  name: string
  abbreviation: string
  color: string
  description: string
  isBuiltin: boolean
  sortOrder: number
  fields: TypeField[]
  copyFieldKey: string | null
  openFieldKey: string | null
  autoTags: string[]
}

export interface CreateTypeInput {
  name: string
  abbreviation?: string
  color?: string
  description?: string
  fields?: TypeField[]
  copyFieldKey?: string | null
  openFieldKey?: string | null
  autoTags?: string[]
}

export interface UpdateTypeInput {
  name?: string
  abbreviation?: string
  color?: string
  description?: string
  fields?: TypeField[]
  copyFieldKey?: string | null
  openFieldKey?: string | null
  autoTags?: string[]
}

export interface GroupRecord {
  id: string
  name: string
  createdAt: number
  tags: string[]
}

export interface Project {
  id: string
  name: string
  description: string
  color: string
  rootPath: string
  archived: boolean
  isFavourite: boolean
  groupName: string
  projectTags: string[]
  createdAt: number
  updatedAt: number
}

export interface Resource {
  id: string
  projectId: string
  type: ResourceType
  name: string
  description: string
  content: string
  extra: Record<string, string>
  isMissing: boolean
  isFavourite: boolean
  isPinned: boolean
  addedViaWatcher: boolean
  fileId: string
  fileSize: number | null
  fileCreatedAt: number | null
  fileModifiedAt: number | null
  internalFilepath: string
  internalInodeNumber: string
  createdAt: number
  updatedAt: number
  lastAccessedAt: number | null
  tags: Tag[]
}

export interface Tag {
  id: string
  name: string
}

export interface TagWithCount {
  id: string
  name: string
  count: number
}

export interface TagCategory {
  id: string
  name: string
  sortOrder: number
  createdAt: number
}

export interface TagAutoApply {
  resourceTypes: ResourceTypeDefinition[]
  watchersGlobal: WatchFolder[]
  watchersByExtension: { folder: WatchFolder; extension: string }[]
}

export interface TagStats {
  usageCount: number
  resources: Resource[]
  projects: Array<{ id: string; name: string }>
  groups: Array<{ id: string; name: string }>
  coOccurring: Array<{ id: string; name: string; count: number }>
  directProjects: Array<{ id: string; name: string }>
  directGroups: Array<{ id: string; name: string }>
  autoApply: TagAutoApply
}

export interface TagWithCountAndCategory {
  id: string
  name: string
  count: number
  categoryId: string | null
}

export interface WatchFolder {
  id: string
  path: string
  label: string
  extensions: string[]
  blacklist: string[]
  depth: number
  enabled: boolean
  folderFileId: string
  extensionTypes: Record<string, string>
  defaultType: string | null
  createdAt: number
}

export interface ProjectWatchFolder {
  id: string
  folderId: string
  projectId: string
  defaultTags: string[]
  defaultType: string | null
  extensionTypes: Record<string, string>
  enabled: boolean
  createdAt: number
}

export interface WatcherDryRunResult {
  passesFilter: boolean
  filterReason: string | null
  projects: Array<{
    projectId: string
    tags: string[]
    typeId: string | null
  }>
}

export interface WatcherEvent {
  id: string
  folderId: string
  projectId: string
  resourceId: string | null
  eventType: 'added' | 'moved' | 'missing' | 'removed' | 'tags_merged'
  filePath: string
  fileName: string
  notes: string
  createdAt: number
}

// Which tier of the watch-time classification cascade produced an `added`
// event's type. Recorded in notes.ruleTier at watch-time (Phase B) so the
// renderer shows authoritative provenance instead of reconstructing it.
export type WatcherRuleTier =
  | 'assignment-extension' | 'assignment-default'
  | 'folder-extension'     | 'folder-default'
  | 'none'

export interface GlobalIgnoreEntry {
  id: string
  pattern: string
}

export interface CreateProjectInput {
  name: string
  description?: string
  color?: string
  rootPath?: string
  groupName?: string
  projectTags?: string[]
}

export interface UpdateProjectInput {
  name?: string
  description?: string
  color?: string
  rootPath?: string
  archived?: boolean
  groupName?: string
}

export interface CreateResourceInput {
  projectId: string
  type: ResourceType
  name: string
  description?: string
  content?: string
  extra?: Record<string, string>
  isFavourite?: boolean
  isPinned?: boolean
  addedViaWatcher?: boolean
  filePath?: string
}

export interface UpdateResourceInput {
  type?: string
  name?: string
  description?: string
  content?: string
  extra?: Record<string, string>
  isMissing?: boolean
  isFavourite?: boolean
  isPinned?: boolean
  clearAddedViaWatcher?: boolean
}

export type TypeFilter =
  | { kind: 'project'; id: string; name: string; color: string }
  | { kind: 'group'; id: string; name: string }

export interface SearchFilters {
  projectId?: string
  type?: ResourceType
  tagIds?: string[]
}

export type TagScope = 'resource' | 'project' | 'group'

export interface ProjectTagCategory {
  id: string
  name: string
  sortOrder: number
  createdAt: number
}

export interface ProjectTagEntry {
  name: string
  count: number
  categoryId: string | null
}

export interface ProjectTagStats {
  usageCount: number
  projects: Array<{ id: string; name: string }>
  coOccurring: Array<{ name: string; count: number }>
}

export interface GroupTagCategory {
  id: string
  name: string
  sortOrder: number
  createdAt: number
}

export interface GroupTagEntry {
  name: string
  count: number
  categoryId: string | null
}

export interface GroupTagStats {
  usageCount: number
  groups: Array<{ id: string; name: string }>
  coOccurring: Array<{ name: string; count: number }>
}

export interface MultiResourceTagStats {
  resources: Resource[]
  projects: Array<{ id: string; name: string }>
  groups: Array<{ id: string; name: string }>
}

export interface ProjectTagNestedTags {
  projectId: string
  projectName: string
  resourceTags: Array<{ id: string; name: string }>
}

export interface GroupTagNestedTags {
  groupId: string
  groupName: string
  resourceTags: Array<{ id: string; name: string }>
  projectTags: Array<{ name: string }>
}


