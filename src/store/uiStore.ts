import { create } from 'zustand'
import { useSettingsStore } from './settingsStore'

type ActivePage = 'home' | 'settings' | 'allTags' | 'types' | 'search' | 'watcher' | { type: 'project'; projectId: string }

interface SidebarListCmd { action: string }
interface SidebarProjectCmd { action: string; id: string }
interface GroupViewCmd { action: string; id?: string; groupName?: string }
interface ProjectViewCmd { action: string; typeId?: string }

export interface AnimationTarget {
  resourceId: string
  matchedFields: string[]
  trigger: number
  fromSearch: boolean
}

export type SearchChip = { type: 'phrase'; value: string } | { type: 'tag'; value: string }

export interface HomeSearchState {
  chips: SearchChip[]
  inputText: string
}

export interface AppNotification {
  id: string
  kind: 'copy' | 'warning' | 'error'
  text: string
  detail?: string
  duration: number
}

interface HomeNavEvent { type: 'fresh' | 'restore'; ts: number }

interface UIStore {
  activePage: ActivePage
  activeGroupId: string | null
  selectedResourceId: string | null
  editingResourceId: string | null
  editingProjectId: string | null
  editingTypeId: string | null
  editingTypeProjectContext: string | null
  deletedResourceIds: string[]
  dismissedAttentionIds: string[]
  collapsedTypeGroups: Record<string, string[]>
  pendingTagFilter: string | null
  animationTarget: AnimationTarget | null
  homeSearchState: HomeSearchState | null
  homeNavEvent: HomeNavEvent | null
  notifications: AppNotification[]
  // Legacy aliases kept for backward-compat callers — they now route into notifications[]
  copyNotification: { text: string; version: number; kind?: 'copy' | 'warning' } | null
  errorNotification: { message: string; detail: string; version: number } | null
  modalStack: string[]
  pendingSidebarListCmd: SidebarListCmd | null
  pendingSidebarProjectCmd: SidebarProjectCmd | null
  pendingGroupViewCmd: GroupViewCmd | null
  pendingProjectViewCmd: ProjectViewCmd | null
  pendingWatcherFolderId: string | null
  pendingDropFlashIds: string[] | null
  projectInfoPanelOpen: boolean
  activeMultiSelectIds: string[]
  pendingShellPaths: Array<{ path: string; fileId: string | null }> | null
  shellShouldExpandSidebar: boolean
  setActivePage: (page: ActivePage) => void
  setActiveGroupId: (id: string | null) => void
  selectResource: (id: string | null) => void
  setEditingResource: (id: string | null) => void
  setEditingProject: (id: string | null) => void
  setEditingType: (id: string | null, projectContext?: string | null) => void
  markResourceDeleted: (id: string) => void
  dismissAttention: (id: string) => void
  toggleTypeGroup: (projectId: string, type: string) => void
  expandAllTypeGroups: (projectId: string) => void
  collapseAllTypeGroups: (projectId: string, typeIds: string[]) => void
  navigateHomeWithTag: (tagId: string) => void
  clearPendingTagFilter: () => void
  setAnimationTarget: (target: AnimationTarget | null) => void
  setHomeSearchState: (state: HomeSearchState | null) => void
  dispatchHomeNav: (type: 'fresh' | 'restore') => void
  showCopyNotification: (text: string, kind?: 'copy' | 'warning') => string
  clearCopyNotification: () => void
  showErrorNotification: (message: string, detail?: string) => string
  clearErrorNotification: () => void
  dismissNotification: (id: string) => void
  pushModal: (id: string) => void
  popModal: () => void
  clearAllModals: () => void
  isTopModal: (id: string) => boolean
  setPendingSidebarListCmd: (cmd: SidebarListCmd | null) => void
  setPendingSidebarProjectCmd: (cmd: SidebarProjectCmd | null) => void
  setPendingGroupViewCmd: (cmd: GroupViewCmd | null) => void
  setPendingProjectViewCmd: (cmd: ProjectViewCmd | null) => void
  setPendingWatcherFolderId: (id: string | null) => void
  setPendingDropFlashIds: (ids: string[] | null) => void
  setProjectInfoPanelOpen: (open: boolean) => void
  setActiveMultiSelectIds: (ids: string[]) => void
  setPendingShellPaths: (items: Array<{ path: string; fileId: string | null }> | null) => void
  clearShellShouldExpandSidebar: () => void
  triggerShellExpandSidebar: () => void
}

function makeId(): string {
  return `n-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

export const useUIStore = create<UIStore>((set, get) => ({
  activePage: 'home',
  activeGroupId: null,
  selectedResourceId: null,
  editingResourceId: null,
  editingProjectId: null,
  editingTypeId: null,
  editingTypeProjectContext: null,
  deletedResourceIds: [],
  dismissedAttentionIds: [],
  collapsedTypeGroups: {},
  pendingTagFilter: null,
  animationTarget: null,
  homeSearchState: null,
  homeNavEvent: null,
  notifications: [],
  copyNotification: null,
  errorNotification: null,
  modalStack: [],
  pendingSidebarListCmd: null,
  pendingSidebarProjectCmd: null,
  pendingGroupViewCmd: null,
  pendingProjectViewCmd: null,
  pendingWatcherFolderId: null,
  pendingDropFlashIds: null,
  projectInfoPanelOpen: false,
  activeMultiSelectIds: [],
  pendingShellPaths: null,
  shellShouldExpandSidebar: false,
  setActivePage: (page) => set({ activePage: page, animationTarget: null, projectInfoPanelOpen: false, selectedResourceId: null, activeMultiSelectIds: [] }),
  setActiveGroupId: (id) => set({ activeGroupId: id }),
  selectResource: (id) => set({ selectedResourceId: id }),
  setEditingResource: (id) => set({ editingResourceId: id }),
  setEditingProject: (id) => set({ editingProjectId: id }),
  setEditingType: (id, projectContext) => set({ editingTypeId: id, editingTypeProjectContext: projectContext ?? null }),
  markResourceDeleted: (id) =>
    set((s) => ({ deletedResourceIds: [...s.deletedResourceIds, id] })),
  dismissAttention: (id) =>
    set((s) => ({
      dismissedAttentionIds: s.dismissedAttentionIds.includes(id)
        ? s.dismissedAttentionIds
        : [...s.dismissedAttentionIds, id],
    })),
  toggleTypeGroup: (projectId, type) =>
    set((s) => {
      const current = s.collapsedTypeGroups[projectId] ?? []
      const isCollapsed = current.includes(type)
      return {
        collapsedTypeGroups: {
          ...s.collapsedTypeGroups,
          [projectId]: isCollapsed ? current.filter((t) => t !== type) : [...current, type],
        },
      }
    }),
  expandAllTypeGroups: (projectId) =>
    set((s) => ({
      collapsedTypeGroups: { ...s.collapsedTypeGroups, [projectId]: [] },
    })),
  collapseAllTypeGroups: (projectId, typeIds) =>
    set((s) => ({
      collapsedTypeGroups: { ...s.collapsedTypeGroups, [projectId]: typeIds },
    })),
  navigateHomeWithTag: (tagId) => set({ activePage: 'home', pendingTagFilter: tagId }),
  clearPendingTagFilter: () => set({ pendingTagFilter: null }),
  setAnimationTarget: (target) => set({ animationTarget: target }),
  setHomeSearchState: (state) => set({ homeSearchState: state }),
  dispatchHomeNav: (type) => set({ homeNavEvent: { type, ts: Date.now() } }),
  showCopyNotification: (text, kind = 'copy') => {
    const id = makeId()
    const { copyNotificationsEnabled, copyNotificationDuration } = useSettingsStore.getState().settings
    if (kind === 'copy' && !copyNotificationsEnabled) return id
    const duration = kind === 'warning' ? 3500 : copyNotificationDuration * 1000
    set((s) => ({
      notifications: [...s.notifications, { id, kind, text, duration }],
      copyNotification: { text, kind, version: (s.copyNotification?.version ?? 0) + 1 },
    }))
    return id
  },
  clearCopyNotification: () => set((s) => ({
    copyNotification: null,
    notifications: s.notifications.filter((n) => n.kind !== 'copy' && n.kind !== 'warning'),
  })),
  showErrorNotification: (message, detail = '') => {
    const id = makeId()
    set((s) => ({
      notifications: [...s.notifications, { id, kind: 'error', text: message, detail, duration: 4000 }],
      errorNotification: { message, detail, version: (s.errorNotification?.version ?? 0) + 1 },
    }))
    return id
  },
  clearErrorNotification: () => set((s) => ({
    errorNotification: null,
    notifications: s.notifications.filter((n) => n.kind !== 'error'),
  })),
  dismissNotification: (id) =>
    set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),
  pushModal: (id) => set((s) => ({ modalStack: [...s.modalStack, id] })),
  popModal: () => set((s) => ({ modalStack: s.modalStack.slice(0, -1) })),
  clearAllModals: () => set({ modalStack: [] }),
  isTopModal: (id) => {
    const { modalStack } = get()
    return modalStack.length > 0 && modalStack[modalStack.length - 1] === id
  },
  setPendingSidebarListCmd: (cmd) => set({ pendingSidebarListCmd: cmd }),
  setPendingSidebarProjectCmd: (cmd) => set({ pendingSidebarProjectCmd: cmd }),
  setPendingGroupViewCmd: (cmd) => set({ pendingGroupViewCmd: cmd }),
  setPendingProjectViewCmd: (cmd) => set({ pendingProjectViewCmd: cmd }),
  setPendingWatcherFolderId: (id) => set({ pendingWatcherFolderId: id }),
  setPendingDropFlashIds: (ids) => set({ pendingDropFlashIds: ids }),
  setProjectInfoPanelOpen: (open) => set({ projectInfoPanelOpen: open }),
  setActiveMultiSelectIds: (ids) => set({ activeMultiSelectIds: ids }),
  setPendingShellPaths: (items) => set({ pendingShellPaths: items }),
  triggerShellExpandSidebar: () => set({ shellShouldExpandSidebar: true }),
  clearShellShouldExpandSidebar: () => set({ shellShouldExpandSidebar: false }),
}))
