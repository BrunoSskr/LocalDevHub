import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Sortable from 'sortablejs'
import { useProjectStore } from '../../store/projectStore'
import { useUIStore } from '../../store/uiStore'
import { useResourceStore } from '../../store/resourceStore'
import { ProjectForm } from '../projects/ProjectForm'
import { CollapsePanel } from '../common/CollapsePanel'
import { ConfirmDialog } from '../common/ConfirmDialog'
import { CountBadge } from '../common/CountBadge'
import { ChevronIcon, HomeIcon, LayersIcon, TagIcon, SettingsIcon, StarIcon, SearchIcon, XIcon, ActivityIcon, SortCustomIcon, SortAlphaIcon, SortBarIcon, FolderIcon, FileIcon } from '../common/Icon'
import { EditGroupModal, DeleteGroupConfirm } from '../common/GroupModals'
import { api } from '../../utils/ipc'
import { useInvalidation } from '../../utils/dataEvents'
import { useContextMenu, type MenuItemDef } from '../common/ContextMenu'
import { dispatchAction } from '../../utils/contextMenuBus'
import { RESOURCE_TYPE_COLORS } from '../../utils/resourceTypeColors'
import { DEFAULT_PROJECT_COLOR, DEFAULT_TYPE_COLOR } from '../../utils/colors'
import { useTypeStore } from '../../store/typeStore'
import { useGroupStore } from '../../store/groupStore'
import { useLabelTagStore } from '../../store/labelTagStore'
import type { Project, Resource } from '../../types'

const LS_GROUP_COLLAPSED_KEY = 'sidebar_group_collapsed'
const LS_SORT_KEY = 'devhub_sidebar_sort'

type SortMode = 'custom' | 'alpha' | 'frequent'

function loadSortMode(): SortMode {
  const raw = localStorage.getItem(LS_SORT_KEY)
  if (raw === 'alpha' || raw === 'frequent') return raw
  return 'custom'
}

function loadCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(LS_GROUP_COLLAPSED_KEY) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

function saveCollapsed(state: Record<string, boolean>): void {
  localStorage.setItem(LS_GROUP_COLLAPSED_KEY, JSON.stringify(state))
}

const DBL_CLICK_MS = 300
const RENAME_MIN_DELAY_MS = 300
const RENAME_MAX_DELAY_MS = 800
const DEFAULT_COLOR = DEFAULT_PROJECT_COLOR

type SearchChip = { type: 'phrase'; value: string } | { type: 'tag'; value: string }

interface PendingGroup {
  key: string
  name: string
}

interface Group {
  key: string
  id: string | null
  name: string
  projects: Project[]
  isPending?: boolean
}

function SidebarClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    let intervalId: ReturnType<typeof setInterval> | null = null
    const msUntilNextMinute = 60000 - (Date.now() % 60000)
    const timeoutId = setTimeout(() => {
      tick()
      intervalId = setInterval(tick, 60000)
    }, msUntilNextMinute)
    return () => {
      clearTimeout(timeoutId)
      if (intervalId !== null) clearInterval(intervalId)
    }
  }, [])
  return (
    <span className="text-xs text-gray-300 select-none tabular-nums leading-none">
      {now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
      {' '}
      {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
    </span>
  )
}

// On hover, surface the full text as a native tooltip only when the element is
// actually clipped (ellipsis showing). Setting `title` lazily on mouse-enter avoids
// a tooltip on names that fit, and needs no ref/observer per row.
function setTitleIfTruncated(e: React.MouseEvent<HTMLElement>) {
  const el = e.currentTarget
  el.title = el.scrollWidth > el.clientWidth ? (el.textContent ?? '') : ''
}

function NavItem({
  label,
  active,
  onClick,
  icon,
  badge,
  badgeVariant = 'default',
  collapsed = false,
}: {
  label: string
  active: boolean
  onClick: () => void
  icon?: React.ReactNode
  badge?: number
  badgeVariant?: 'default' | 'attention'
  collapsed?: boolean
}) {
  return (
    <button
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      className={`w-full flex items-center gap-2 pr-3 py-[6px] text-sm text-left border-l-2 transition-none ${
        active
          ? 'border-transparent bg-[var(--clr-selected-bg)] text-gray-100'
          : 'border-transparent text-gray-300 hover:bg-[var(--clr-hover-bg)] hover:text-gray-100'
      }`}
      style={{ paddingLeft: collapsed ? '20px' : '12px', transition: 'padding-left 220ms cubic-bezier(0.4, 0, 0.2, 1)' }}
    >
      {icon && <span className="flex-shrink-0">{icon}</span>}
      <span
        className="flex-1 overflow-hidden whitespace-nowrap"
        style={{ opacity: collapsed ? 0 : 1, transition: 'opacity 220ms cubic-bezier(0.4, 0, 0.2, 1)' }}
      >
        {label}
      </span>
      {badge != null && badge > 0 && (
        <span
          className="flex-shrink-0"
          style={{ opacity: collapsed ? 0 : 1, transition: 'opacity 220ms cubic-bezier(0.4, 0, 0.2, 1)' }}
        >
          <CountBadge count={badge} variant={badgeVariant} />
        </span>
      )}
    </button>
  )
}

export function Sidebar({ collapsed: sidebarCollapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const {
    activePage, setActivePage, selectResource, setAnimationTarget,
    pendingSidebarProjectCmd, setPendingSidebarProjectCmd,
    pendingGroupViewCmd, setPendingGroupViewCmd,
    dispatchHomeNav, setActiveGroupId,
  } = useUIStore()

  const { projects, fetchProjects, createProject, updateProject, deleteProject, reorderProjectsInGroup } = useProjectStore()
  const { resourcesByProject, createResource, updateResource } = useResourceStore()
  const { types, fetchTypes } = useTypeStore()
  const { openMenu, menuNode } = useContextMenu()

  // ─── UI state ────────────────────────────────────────────────────────────────
  const [showProjectForm, setShowProjectForm] = useState(false)

  // ─── Search state ─────────────────────────────────────────────────────────
  const [search, setSearch] = useState('')
  const [searchChips, setSearchChips] = useState<SearchChip[]>([])
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false)
  const [searchTabSuggestions, setSearchTabSuggestions] = useState<string[]>([])
  const [searchTabCursor, setSearchTabCursor] = useState(-1)
  const [searchPreTabInput, setSearchPreTabInput] = useState('')
  const [focusedChipIdx, setFocusedChipIdx] = useState(-1)
  const [hoveredChipIdx, setHoveredChipIdx] = useState(-1)
  const chipRefs = useRef<Array<HTMLSpanElement | null>>([])
  const searchInputRef = useRef<HTMLInputElement>(null)
  const suggestionRefs = useRef<Array<HTMLButtonElement | null>>([])

  // ─── Group state ──────────────────────────────────────────────────────────
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(loadCollapsed)
  const collapsedRef = useRef(collapsed)
  collapsedRef.current = collapsed
  const [sortMode, setSortMode] = useState<SortMode>(loadSortMode)
  const dbGroups = useGroupStore((s) => s.groups)
  const [pendingGroups, setPendingGroups] = useState<PendingGroup[]>([])

  // Group inline rename
  const [editingGroupKey, setEditingGroupKey] = useState<string | null>(null)
  const [groupRenameValue, setGroupRenameValue] = useState('')
  const [isNewGroup, setIsNewGroup] = useState(false)
  const groupRenameInputRef = useRef<HTMLInputElement>(null)

  // Delete group confirm
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<{
    key: string
    id: string | null
    name: string
    projectIds: string[]
  } | null>(null)

  // Edit group modal
  const [editGroupTarget, setEditGroupTarget] = useState<{
    key: string
    id: string
    name: string
    tags: string[]
  } | null>(null)
  const groupTagEntries = useLabelTagStore((s) => s.groupTags)
  const allGroupTagNames = useMemo(() => groupTagEntries.map((t) => t.name), [groupTagEntries])

  // ─── Project state ────────────────────────────────────────────────────────
  // Project inline rename
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const [projectRenameValue, setProjectRenameValue] = useState('')
  const [isNewProject, setIsNewProject] = useState(false)
  const projectRenameInputRef = useRef<HTMLInputElement>(null)

  const [deleteProjectConfirmId, setDeleteProjectConfirmId] = useState<string | null>(null)

  // Project expand/favourites
  const [expandedProjects, setExpandedProjects] = useState<string[]>([])
  const [sidebarFavourites, setSidebarFavourites] = useState<Record<string, Resource[]>>({})

  // ─── Drag state ───────────────────────────────────────────────────────────
  // Group SortableJS drag — snapshot so we can collapse-all during drag and restore after
  const savedCollapsedForGroupDrag = useRef<Record<string, boolean> | null>(null)

  // Project SortableJS drag (for group reassign)
  const [dragProjectId, setDragProjectId] = useState<string | null>(null)
  const [dragOverGroupKey, setDragOverGroupKey] = useState<string | null>(null)
  const dragCounters = useRef<Record<string, number>>({})
  const dragExpandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isDraggingProjectRef = useRef(false)
  const dragOverGroupKeyRef = useRef<string | null>(null)
  const dragSourceGroupKeyRef = useRef<string | null>(null)

  // File drag state (files dragged from Windows)
  const [fileAnyDragActive, setFileAnyDragActive] = useState(false)
  const [fileDragTargetId, setFileDragTargetId] = useState<string | null>(null)
  const fileDragCounters = useRef<Record<string, number>>({})
  const fileDragExpandProjectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fileDragExpandGroupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [fileDragHoverGroupKey, setFileDragHoverGroupKey] = useState<string | null>(null)

  // Note-fav file drag
  const [noteFavDragTargetId, setNoteFavDragTargetId] = useState<string | null>(null)
  const noteFavDragCounters = useRef<Record<string, number>>({})

  // ─── SortableJS refs ──────────────────────────────────────────────────────
  const groupListRef = useRef<HTMLDivElement>(null)
  const groupSortableRef = useRef<Sortable | null>(null)

  const projectListRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const projectSortablesMap = useRef<Map<string, Sortable>>(new Map())

  // Click timing
  const projectLastClickTime = useRef<Record<string, number>>({})
  const favClickTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const groupClickTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const sidebarRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  // ─── Watcher badge ────────────────────────────────────────────────────────
  const [watcherBadge, setWatcherBadge] = useState(0)

  const refreshWatcherBadge = useCallback(() => {
    if (useUIStore.getState().activePage === 'watcher') return
    const since = parseInt(localStorage.getItem('watcherLastVisit') ?? '0', 10)
    api.getWatcherUnreadCount(since).then(setWatcherBadge).catch(() => {})
  }, [])

  useEffect(() => { refreshWatcherBadge() }, [refreshWatcherBadge])

  // Unread count is an aggregate over watcher_events — refetch once per
  // batch (a 20-file burst = a few refetches, not 20 local increments)
  useInvalidation(['watcherEvent'], refreshWatcherBadge)

  useEffect(() => {
    if (activePage === 'watcher') {
      localStorage.setItem('watcherLastVisit', String(Date.now()))
      setWatcherBadge(0)
    }
  }, [activePage])

  // ─── Derived ─────────────────────────────────────────────────────────────
  const isHome = activePage === 'home'
  const isTypes = activePage === 'types'
  const isAllTags = activePage === 'allTags'
  const isSettings = activePage === 'settings'
  const isWatcher = activePage === 'watcher'
  const activeProjectId =
    typeof activePage === 'object' && activePage.type === 'project'
      ? activePage.projectId
      : null

  // ─── Init ─────────────────────────────────────────────────────────────────
  // Groups and group-tag names come from shared live stores (warmed by
  // initDataEvents); projects/types fetches are idempotent belt-and-suspenders
  useEffect(() => {
    fetchProjects()
    fetchTypes()
  }, [])

  useEffect(() => {
    if (searchTabCursor < 0) return
    suggestionRefs.current[searchTabCursor]?.scrollIntoView({ block: 'nearest' })
  }, [searchTabCursor])

  // Populate sidebarFavourites from loaded resources
  useEffect(() => {
    setSidebarFavourites((prev) => {
      const next = { ...prev }
      for (const projectId of Object.keys(resourcesByProject)) {
        if (resourcesByProject[projectId]) {
          next[projectId] = resourcesByProject[projectId]
            .filter((r) => r.isFavourite)
            .sort((a, b) => b.updatedAt - a.updatedAt)
        }
      }
      return next
    })
  }, [resourcesByProject])

  // Focus rename inputs when entering rename mode
  useEffect(() => {
    if (editingGroupKey && groupRenameInputRef.current) {
      groupRenameInputRef.current.focus()
      groupRenameInputRef.current.select()
      groupRenameInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [editingGroupKey])

  useEffect(() => {
    if (editingProjectId && projectRenameInputRef.current) {
      projectRenameInputRef.current.focus()
      projectRenameInputRef.current.select()
      projectRenameInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [editingProjectId])

  // Document-level dragend cleanup
  useEffect(() => {
    function onDragEnd() {
      resetFileDragState()
      if (isDraggingProjectRef.current) {
        isDraggingProjectRef.current = false
        dragSourceGroupKeyRef.current = null
        document.body.classList.remove('grabbing-cursor')
        setDragProjectId(null)
        setDragOverGroupKey(null)
        dragOverGroupKeyRef.current = null
        dragCounters.current = {}
      }
    }
    document.addEventListener('dragend', onDragEnd)
    return () => document.removeEventListener('dragend', onDragEnd)
  }, [])

  // Edge auto-scroll: rAF loop while cursor is in the top/bottom trigger zone during drag.
  useEffect(() => {
    const el = scrollContainerRef.current
    if (!el) return

    let dragging = false
    let rafId: number | null = null
    let edgeDir = 0    // -1 = scroll up, 0 = idle, 1 = scroll down
    let edgeSpeed = 0  // px per frame
    let lastCursorX = 0
    let lastCursorY = 0

    const EDGE_ZONE = 64   // px from top/bottom edge that triggers auto-scroll
    const MAX_SPEED = 14   // px per animation frame at full proximity

    // After any scroll (rAF frame or wheel), check which group is under the
    // stationary cursor and keep the drop-target highlight in sync. Uses
    // elementFromPoint so both the project list AND the group header (which now
    // carries data-group-key) are resolved correctly — including collapsed groups
    // whose project list has zero height.
    function recomputeDropTarget() {
      if (!isDraggingProjectRef.current) return
      const hit = document.elementFromPoint(lastCursorX, lastCursorY) as HTMLElement | null
      const groupEl = hit?.closest('[data-group-key]') as HTMLElement | null
      const newKey = groupEl?.dataset.groupKey ?? null
      const srcKey = dragSourceGroupKeyRef.current
      const highlight = newKey && newKey !== srcKey ? newKey : null
      if (highlight !== dragOverGroupKeyRef.current) {
        dragOverGroupKeyRef.current = highlight
        setDragOverGroupKey(highlight)
      }
    }

    function edgeLoop() {
      if (edgeDir === 0) { rafId = null; return }
      el.scrollBy({ top: edgeDir * edgeSpeed })
      recomputeDropTarget()
      rafId = requestAnimationFrame(edgeLoop)
    }

    function setEdge(dir: number, speed: number) {
      edgeDir = dir
      edgeSpeed = speed
      if (dir !== 0 && rafId === null) rafId = requestAnimationFrame(edgeLoop)
      if (dir === 0 && rafId !== null) { cancelAnimationFrame(rafId); rafId = null }
    }

    const onDragStart = () => { dragging = true }
    const onDragEnd   = () => { dragging = false; setEdge(0, 0) }

const onDragOver = (e: DragEvent) => {
      if (!dragging) return
      lastCursorX = e.clientX
      lastCursorY = e.clientY
      const rect = el.getBoundingClientRect()
      const fromTop    = e.clientY - rect.top
      const fromBottom = rect.bottom - e.clientY
      if (fromTop < EDGE_ZONE) {
        setEdge(-1, Math.round(MAX_SPEED * (1 - fromTop / EDGE_ZONE)))
      } else if (fromBottom < EDGE_ZONE) {
        setEdge(1,  Math.round(MAX_SPEED * (1 - fromBottom / EDGE_ZONE)))
      } else {
        setEdge(0, 0)
      }
    }

    document.addEventListener('dragstart', onDragStart, true)
    document.addEventListener('dragend',   onDragEnd,   true)
    el.addEventListener('dragover', onDragOver)

    return () => {
      document.removeEventListener('dragstart', onDragStart, true)
      document.removeEventListener('dragend',   onDragEnd,   true)
      el.removeEventListener('dragover', onDragOver)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [])

  // Auto-expand a collapsed group after hovering it for 800 ms during a project drag
  useEffect(() => {
    if (dragExpandTimerRef.current !== null) {
      clearTimeout(dragExpandTimerRef.current)
      dragExpandTimerRef.current = null
    }
    if (!dragOverGroupKey || !isDraggingProjectRef.current) return

    dragExpandTimerRef.current = setTimeout(() => {
      dragExpandTimerRef.current = null
      if (dragOverGroupKeyRef.current !== dragOverGroupKey) return
      if (!isDraggingProjectRef.current) return
      setCollapsed((prev) => {
        const isCollapsed = prev[dragOverGroupKey] ?? true
        if (!isCollapsed) return prev
        const next = { ...prev, [dragOverGroupKey]: false }
        saveCollapsed(next)
        return next
      })
    }, 800)
  }, [dragOverGroupKey])

  // Auto-expand a project's favourites after hovering it for 600 ms during a Windows file drag
  useEffect(() => {
    if (fileDragExpandProjectTimerRef.current !== null) {
      clearTimeout(fileDragExpandProjectTimerRef.current)
      fileDragExpandProjectTimerRef.current = null
    }
    if (!fileDragTargetId) return
    const targetId = fileDragTargetId
    fileDragExpandProjectTimerRef.current = setTimeout(() => {
      fileDragExpandProjectTimerRef.current = null
      expandProject(targetId)
    }, 600)
  }, [fileDragTargetId])

  // F2 rename active project
  const activePageRef = useRef(activePage)
  activePageRef.current = activePage
  const projectsRef = useRef(projects)
  projectsRef.current = projects

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'F2') return
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
      const page = activePageRef.current
      if (typeof page !== 'object' || page.type !== 'project') return
      const project = projectsRef.current.find((p) => p.id === page.projectId)
      if (!project) return
      setEditingProjectId(page.projectId)
      setProjectRenameValue(project.name)
      setIsNewProject(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  // Consume pendingSidebarProjectCmd (rename from context menu)
  useEffect(() => {
    if (!pendingSidebarProjectCmd) return
    const { action, id } = pendingSidebarProjectCmd
    setPendingSidebarProjectCmd(null)
    if (action === 'rename') {
      const project = projects.find((p) => p.id === id)
      if (project) {
        setEditingProjectId(id)
        setProjectRenameValue(project.name)
        setIsNewProject(false)
      }
    }
  }, [pendingSidebarProjectCmd])

  // ─── Group logic ─────────────────────────────────────────────────────────
  const groups = useMemo((): Group[] => {
    const named: Record<string, Project[]> = {}
    for (const g of dbGroups) {
      named[g.name] = []
    }
    for (const p of projects) {
      if (!p.archived && p.groupName && !(p.groupName in named)) {
        named[p.groupName] = []
      }
    }

    const ungrouped: Project[] = []
    for (const p of projects.filter((p) => !p.archived)) {
      if (p.groupName && p.groupName in named) {
        named[p.groupName].push(p)
      } else if (!p.groupName) {
        ungrouped.push(p)
      }
    }

    const result: Group[] = dbGroups.map((dbGroup) => ({
      key: dbGroup.name,
      id: dbGroup.id,
      name: dbGroup.name,
      projects: named[dbGroup.name] ?? [],
    }))

    for (const name of Object.keys(named)) {
      if (!dbGroups.some((g) => g.name === name)) {
        result.push({ key: name, id: null, name, projects: named[name] })
      }
    }

    for (const pg of pendingGroups) {
      if (!result.some((r) => r.name === pg.name)) {
        result.push({ key: pg.key, id: null, name: pg.name, projects: [], isPending: true })
      }
    }

    if (ungrouped.length > 0) {
      result.push({ key: '__ungrouped__', id: null, name: '', projects: ungrouped })
    }

    return result
  }, [dbGroups, projects, pendingGroups])

  // Consume pendingGroupViewCmd
  useEffect(() => {
    if (!pendingGroupViewCmd) return
    const { action, id, groupName } = pendingGroupViewCmd
    setPendingGroupViewCmd(null)
    switch (action) {
      case 'new-group':
        handleNewGroup()
        break
      case 'new-project':
        handleNewProject('')
        break
      case 'expand-all':
        handleExpandAll()
        break
      case 'collapse-all':
        handleCollapseAll()
        break
      case 'new-project-in-group':
        handleNewProject(groupName ?? '')
        break
      case 'rename-group':
        if (id) {
          setEditingGroupKey(id)
          setGroupRenameValue(groupName ?? '')
          setIsNewGroup(false)
        }
        break
      case 'edit-group': {
        if (!id) break
        const dbGroup = dbGroups.find((g) => g.name === groupName)
        if (!dbGroup) break
        setEditGroupTarget({ key: id, id: dbGroup.id, name: groupName ?? '', tags: dbGroup.tags })
        break
      }
      case 'delete-group': {
        if (!id) break
        const group = groups.find((g) => g.key === id)
        setDeleteGroupTarget({
          key: id,
          id: group?.id ?? null,
          name: groupName ?? '',
          projectIds: group?.projects.map((p) => p.id) ?? [],
        })
        break
      }
      case 'rename-project': {
        if (!id) break
        const project = projects.find((p) => p.id === id)
        if (project) {
          setEditingProjectId(project.id)
          setProjectRenameValue(project.name)
          setIsNewProject(false)
        }
        break
      }
      // Triggered from All Tags pane 3: expand the group containing this project
      // and also expand the project's favourites in the sidebar tree
      case 'reveal-for-resource': {
        if (!id) break
        const project = projects.find((p) => p.id === id)
        if (!project) break
        const targetKey = project.groupName || '__ungrouped__'
        setCollapsed((prev) => {
          const next: Record<string, boolean> = {}
          for (const g of groups) next[g.key] = g.key !== targetKey
          saveCollapsed(next)
          return next
        })
        void expandProject(id)
        break
      }
      // Triggered from All Tags pane 3: expand the group containing this project
      case 'reveal-for-project': {
        if (!id) break
        const project = projects.find((p) => p.id === id)
        if (!project) break
        const targetKey = project.groupName || '__ungrouped__'
        setCollapsed((prev) => {
          const next: Record<string, boolean> = {}
          for (const g of groups) next[g.key] = g.key !== targetKey
          saveCollapsed(next)
          return next
        })
        break
      }
      // Triggered from All Tags pane 3: expand this group and collapse all others
      case 'reveal-for-group': {
        if (!id) break
        const targetGroup = groups.find((g) => g.id === id)
        if (!targetGroup) break
        setCollapsed((prev) => {
          const next: Record<string, boolean> = {}
          for (const g of groups) next[g.key] = g.key !== targetGroup.key
          saveCollapsed(next)
          return next
        })
        break
      }
    }
  }, [pendingGroupViewCmd])

  // ─── Search chips derived state ───────────────────────────────────────────
  const phraseFilters = useMemo(
    () => searchChips.filter((c) => c.type === 'phrase').map((c) => c.value),
    [searchChips],
  )

  const isSearchActive = searchChips.length > 0 || search !== ''

  // ─── Autocomplete suggestions (names only) ────────────────────────────────
  const allSidebarNames = useMemo(() => {
    const names = new Set<string>()
    for (const g of dbGroups) {
      if (g.name) names.add(g.name)
    }
    for (const p of projects) {
      if (!p.archived) names.add(p.name)
    }
    for (const favs of Object.values(sidebarFavourites)) {
      for (const r of favs) names.add(r.name)
    }
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [dbGroups, projects, sidebarFavourites])

  const rawSearchSuggestions = useMemo(() => {
    const lower = search.toLowerCase()
    if (!lower) return []
    const locked = new Set(phraseFilters)
    return allSidebarNames.filter((n) => n.toLowerCase().includes(lower) && !locked.has(n))
  }, [allSidebarNames, search, phraseFilters])

  const displaySearchSuggestions = searchTabCursor >= 0 ? searchTabSuggestions : rawSearchSuggestions

  function addPhraseChip(phrase: string) {
    if (!phrase) return
    setSearchChips((prev) =>
      prev.some((c) => c.type === 'phrase' && c.value === phrase)
        ? prev
        : [...prev, { type: 'phrase', value: phrase }],
    )
    setSearch('')
    setSearchDropdownOpen(false)
  }

  function exitSearchTabMode() {
    setSearchTabCursor(-1)
    setSearchTabSuggestions([])
    setSearchPreTabInput('')
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const dropdownVisible = searchDropdownOpen && displaySearchSuggestions.length > 0

    if (e.key === 'ArrowDown' && dropdownVisible) {
      e.preventDefault()
      if (searchTabCursor === -1) {
        if (rawSearchSuggestions.length === 0) return
        setSearchTabSuggestions(rawSearchSuggestions)
        setSearchPreTabInput(search)
        setSearchTabCursor(0)
        setSearch(rawSearchSuggestions[0])
      } else {
        const next = (searchTabCursor + 1) % searchTabSuggestions.length
        setSearchTabCursor(next)
        setSearch(searchTabSuggestions[next])
      }
      setSearchDropdownOpen(true)
      return
    }

    if (e.key === 'ArrowUp' && dropdownVisible) {
      e.preventDefault()
      if (searchTabCursor === -1) {
        if (rawSearchSuggestions.length === 0) return
        setSearchTabSuggestions(rawSearchSuggestions)
        setSearchPreTabInput(search)
        const lastIdx = rawSearchSuggestions.length - 1
        setSearchTabCursor(lastIdx)
        setSearch(rawSearchSuggestions[lastIdx])
      } else {
        const prev = (searchTabCursor - 1 + searchTabSuggestions.length) % searchTabSuggestions.length
        setSearchTabCursor(prev)
        setSearch(searchTabSuggestions[prev])
      }
      setSearchDropdownOpen(true)
      return
    }

    if (e.key === 'Tab') {
      e.preventDefault()
      if (searchTabCursor === -1) {
        if (rawSearchSuggestions.length === 0) return
        setSearchTabSuggestions(rawSearchSuggestions)
        setSearchPreTabInput(search)
        if (e.shiftKey) {
          const lastIdx = rawSearchSuggestions.length - 1
          setSearchTabCursor(lastIdx)
          setSearch(rawSearchSuggestions[lastIdx])
        } else {
          setSearchTabCursor(0)
          setSearch(rawSearchSuggestions[0])
        }
      } else if (e.shiftKey) {
        const prev = (searchTabCursor - 1 + searchTabSuggestions.length) % searchTabSuggestions.length
        setSearchTabCursor(prev)
        setSearch(searchTabSuggestions[prev])
      } else {
        const next = (searchTabCursor + 1) % searchTabSuggestions.length
        setSearchTabCursor(next)
        setSearch(searchTabSuggestions[next])
      }
      setSearchDropdownOpen(true)
    } else if (e.key === 'Enter') {
      if (searchTabCursor >= 0 && searchTabSuggestions.length > 0) {
        addPhraseChip(searchTabSuggestions[searchTabCursor])
      } else if (search.trim()) {
        addPhraseChip(search.trim())
      }
    } else if (e.key === 'ArrowLeft') {
      const inp = searchInputRef.current
      if (inp && inp.selectionStart === 0 && searchChips.length > 0) {
        e.preventDefault()
        chipRefs.current[searchChips.length - 1]?.focus()
      }
    } else if (e.key === 'Backspace' && search === '' && searchChips.length > 0) {
      setSearchChips((prev) => prev.slice(0, -1))
      exitSearchTabMode()
    } else if (e.key === 'Escape') {
      if (searchTabCursor >= 0) {
        setSearch(searchPreTabInput)
        setSearchTabCursor(-1)
        setSearchTabSuggestions([])
        setSearchPreTabInput('')
        setSearchDropdownOpen(true)
      } else {
        setSearch('')
        setSearchChips([])
        setSearchDropdownOpen(false)
        exitSearchTabMode()
      }
    }
  }

  function handleChipKeyDown(e: React.KeyboardEvent<HTMLSpanElement>, i: number) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      if (i > 0) chipRefs.current[i - 1]?.focus()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      if (i < searchChips.length - 1) {
        chipRefs.current[i + 1]?.focus()
      } else {
        searchInputRef.current?.focus()
      }
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      e.nativeEvent.stopPropagation()
      setSearchChips((prev) => prev.filter((_, idx) => idx !== i))
      setTimeout(() => {
        if (i > 0) chipRefs.current[i - 1]?.focus()
        else searchInputRef.current?.focus()
      }, 0)
    }
  }

  // ─── Group logic ──────────────────────────────────────────────────────────

  // All searchable phrase terms (chips + live input)
  const allPhraseTerms = useMemo(() => {
    const terms = [...phraseFilters]
    if (search.trim()) terms.push(search.trim())
    return terms
  }, [phraseFilters, search])

  function projectMatchesSearch(p: Project): boolean {
    if (allPhraseTerms.length === 0) return true
    return allPhraseTerms.every((phrase) => {
      const lower = phrase.toLowerCase()
      if (p.name.toLowerCase().includes(lower)) return true
      const favs = sidebarFavourites[p.id] ?? []
      return favs.some((r) => r.name.toLowerCase().includes(lower))
    })
  }

  function groupMatchesSearch(group: Group): boolean {
    if (allPhraseTerms.length === 0) return true
    return allPhraseTerms.every((phrase) =>
      group.name.toLowerCase().includes(phrase.toLowerCase())
    )
  }

  // Filter groups for display when searching
  const visibleGroups = useMemo((): Group[] => {
    if (!isSearchActive) return groups
    return groups
      .map((g) => {
        const groupNameMatch = g.key !== '__ungrouped__' && groupMatchesSearch(g)
        const visibleProjects = g.projects.filter(projectMatchesSearch)
        if (visibleProjects.length === 0 && !groupNameMatch && !g.isPending) return null
        return { ...g, projects: visibleProjects }
      })
      .filter((g): g is Group => g !== null)
  }, [groups, isSearchActive, allPhraseTerms, sidebarFavourites])

  const rawNamedGroups = visibleGroups.filter((g) => g.key !== '__ungrouped__')
  const ungroupedSection = visibleGroups.find((g) => g.key === '__ungrouped__')

  // Apply sort mode to groups (and to projects within each group)
  const namedGroups = useMemo((): Group[] => {
    if (isSearchActive) return rawNamedGroups  // search manages order

    function groupWeight(g: Group): number {
      return g.projects.reduce((sum, p) => sum + (resourcesByProject[p.id]?.length ?? 0), 0)
    }

    const sorted = [...rawNamedGroups]
    if (sortMode === 'alpha') {
      sorted.sort((a, b) => a.name.localeCompare(b.name))
      return sorted.map((g) => ({
        ...g,
        projects: [...g.projects].sort((a, b) => a.name.localeCompare(b.name)),
      }))
    }
    if (sortMode === 'frequent') {
      sorted.sort((a, b) => b.projects.length - a.projects.length || a.name.localeCompare(b.name))
      return sorted.map((g) => ({
        ...g,
        projects: [...g.projects].sort((a, b) => a.name.localeCompare(b.name)),
      }))
    }
    return sorted  // 'custom' = existing DB / drag order
  }, [rawNamedGroups, sortMode, isSearchActive, resourcesByProject])

  // ─── Group collapse ───────────────────────────────────────────────────────

  function toggleGroupCollapsed(key: string) {
    setCollapsed((prev) => {
      const next = { ...prev, [key]: !(prev[key] ?? true) }
      saveCollapsed(next)
      return next
    })
  }

  function isGroupCollapsed(key: string): boolean {
    if (isSearchActive) return false
    return collapsed[key] ?? true
  }

  // Pre-load favourites for all projects when search is activated so fav names are searchable
  useEffect(() => {
    if (!isSearchActive) return
    projects.forEach(async (p) => {
      if (sidebarFavourites[p.id] !== undefined) return
      const favs = await api.getFavouritesByProject(p.id)
      setSidebarFavourites((prev) => ({ ...prev, [p.id]: favs }))
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSearchActive, projects])

  // ─── Group SortableJS ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!groupListRef.current) return
    groupSortableRef.current?.destroy()
    groupSortableRef.current = null
    if (isSearchActive || sortMode !== 'custom') return

    groupSortableRef.current = new Sortable(groupListRef.current, {
      animation: 150,
      easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
      ghostClass: 'group-list-ghost',
      dragClass: 'group-list-drag',
      handle: '.group-drag-handle',
      onStart: () => {
        document.body.classList.add('grabbing-cursor')
        // Snapshot current collapsed state via ref (not the stale closure value).
        // Derive group keys from the live DOM so namedGroups stale closure is avoided.
        savedCollapsedForGroupDrag.current = { ...collapsedRef.current }
        const allCollapsed: Record<string, boolean> = {}
        if (groupListRef.current) {
          Array.from(groupListRef.current.children).forEach((child) => {
            const header = child.querySelector('[data-group-key]') as HTMLElement | null
            const key = header?.dataset.groupKey
            if (key) allCollapsed[key] = true
          })
        }
        setCollapsed(allCollapsed)
      },
      onEnd: async (evt) => {
        document.body.classList.remove('grabbing-cursor')
        // Restore collapsed state (covers completed drags and Escape cancels).
        if (savedCollapsedForGroupDrag.current !== null) {
          const restored = savedCollapsedForGroupDrag.current
          savedCollapsedForGroupDrag.current = null
          setCollapsed(restored)
          saveCollapsed(restored)
        }
        // Defensive class cleanup.
        evt.item.classList.remove('group-list-drag', 'group-list-ghost')
        if (groupListRef.current) {
          Array.from(groupListRef.current.children).forEach((child) => {
            child.classList.remove('group-list-drag', 'group-list-ghost')
          })
        }
        // Scroll the dragged group's header into view after the CollapsePanel
        // animation finishes (220ms). Groups above may be expanding during that
        // window and would push the target out of view if we scroll too early.
        const itemEl = evt.item as HTMLElement
        setTimeout(() => {
          itemEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        }, 260)

        const { oldIndex, newIndex } = evt
        const shouldReorder =
          oldIndex !== undefined && newIndex !== undefined &&
          oldIndex !== newIndex && !!groupListRef.current

        if (shouldReorder && groupListRef.current) {
          const newOrder = Array.from(groupListRef.current.children)
            .map((el) => el.getAttribute('data-id'))
            .filter((id): id is string => !!id)
          // Optimistic: SortableJS already moved the DOM; the reorder event
          // confirms via the store refetch
          useGroupStore.setState((prev) => {
            const idToIdx = new Map(newOrder.map((id, i) => [id, i]))
            return { groups: [...prev.groups].sort((a, b) => (idToIdx.get(a.id) ?? 999) - (idToIdx.get(b.id) ?? 999)) }
          })
          await api.reorderGroups(newOrder)
        }
      },
    })

    return () => {
      groupSortableRef.current?.destroy()
      groupSortableRef.current = null
    }
  }, [isSearchActive, sortMode])

  // ─── Project SortableJS (within-group reorder + cross-group drag) ──────────
  useEffect(() => {
    projectSortablesMap.current.forEach((s) => s.destroy())
    projectSortablesMap.current.clear()

    if (isSearchActive || sortMode !== 'custom') return

    const allGroups = [...namedGroups, ...(ungroupedSection ? [ungroupedSection] : [])]

    for (const group of allGroups) {
      const el = projectListRefs.current.get(group.key)
      if (!el) continue

      const sortable = new Sortable(el, {
        group: { name: 'sidebar-projects', pull: true, put: ['sidebar-projects'] },
        sort: true,
        animation: 150,
        ghostClass: 'sidebar-project-ghost',
        dragClass: 'sidebar-project-drag',
        filter: 'input',
        preventOnFilter: true,
        onStart: (evt) => {
          isDraggingProjectRef.current = true
          dragSourceGroupKeyRef.current = (evt.from as HTMLElement).getAttribute('data-group-key')
          document.body.classList.add('grabbing-cursor')
          const projectId = evt.item.getAttribute('data-id')
          if (projectId) setDragProjectId(projectId)
          dragCounters.current = {}
          dragOverGroupKeyRef.current = null
        },
        onMove: (evt) => {
          if (!isDraggingProjectRef.current) return
          const toKey = (evt.to as HTMLElement).getAttribute('data-group-key')
          const fromKey = (evt.from as HTMLElement).getAttribute('data-group-key')
          const highlight = toKey !== fromKey ? toKey : null
          if (highlight !== dragOverGroupKeyRef.current) {
            dragOverGroupKeyRef.current = highlight
            setDragOverGroupKey(highlight)
          }
        },
        onEnd: async (evt) => {
          isDraggingProjectRef.current = false
          dragSourceGroupKeyRef.current = null
          document.body.classList.remove('grabbing-cursor')
          setDragProjectId(null)
          const targetGroupKey = dragOverGroupKeyRef.current
          setDragOverGroupKey(null)
          dragOverGroupKeyRef.current = null
          dragCounters.current = {}

          const projectId = evt.item.getAttribute('data-id')
          if (!projectId) return
          const project = projects.find((p) => p.id === projectId)
          if (!project) return

          const sourceGroupKey = (evt.from as HTMLElement).getAttribute('data-group-key')
          const dropContainerKey = (evt.to as HTMLElement).getAttribute('data-group-key')

          // Cross-group: dropped into a different container OR hovered over a different group header
          const movedContainer = dropContainerKey !== null && dropContainerKey !== sourceGroupKey
          const effectiveTargetKey = movedContainer ? dropContainerKey : targetGroupKey

          if (!effectiveTargetKey || effectiveTargetKey === sourceGroupKey) {
            // Within-group reorder — use current DOM order from source container
            const newOrder = Array.from(evt.from.children)
              .map((el) => el.getAttribute('data-id'))
              .filter((id): id is string => !!id)
            if (newOrder.length > 0) {
              await reorderProjectsInGroup(newOrder)
            }
            return
          }

          // Capture drop position before reverting DOM
          const dropIdx = movedContainer ? (evt.newIndex ?? 0) : undefined

          // Cross-group drag: revert SortableJS DOM movement so React can re-render
          if (evt.from !== evt.to) {
            const oldIdx = evt.oldIndex ?? 0
            evt.from.insertBefore(evt.item, Array.from(evt.from.children)[oldIdx] ?? null)
          }

          let finalGroupName: string
          if (effectiveTargetKey === '__ungrouped__') {
            finalGroupName = ''
          } else {
            const targetGroup = allGroups.find((g) => g.key === effectiveTargetKey)
            if (!targetGroup) return
            finalGroupName = targetGroup.name
          }

          if (project.groupName === finalGroupName) return

          // Build target group order with moved project at drop position
          const targetGroupIds = projects
            .filter((p) => p.id !== projectId && (finalGroupName ? p.groupName === finalGroupName : !p.groupName))
            .map((p) => p.id)
          const insertAt = dropIdx !== undefined ? Math.min(dropIdx, targetGroupIds.length) : targetGroupIds.length
          targetGroupIds.splice(insertAt, 0, projectId)

          // Single atomic optimistic update: change group + reorder in one set() so React
          // renders once at the correct position instead of twice (wrong spot then right spot).
          // Slot preservation: only the target group's array positions are reshuffled;
          // every other group's relative order is left intact.
          useProjectStore.setState((s) => {
            const idSet = new Set(targetGroupIds)
            // Apply group change first so the moved project counts as a target-group member
            const withMoved = s.projects.map((p) =>
              p.id === projectId ? { ...p, groupName: finalGroupName } : p
            )
            const slots: number[] = []
            withMoved.forEach((p, i) => { if (idSet.has(p.id)) slots.push(i) })
            const ordered = targetGroupIds.map((id) => withMoved.find((p) => p.id === id)!)
            const result = [...withMoved]
            slots.forEach((slot, i) => { result[slot] = ordered[i] })
            return { projects: result }
          })
          // Persist to DB; call api directly for reorder to avoid a redundant store set().
          await updateProject(projectId, { groupName: finalGroupName })
          await api.reorderProjectsInGroup(targetGroupIds)

          if (effectiveTargetKey.startsWith('__pending__')) {
            setPendingGroups((prev) => prev.filter((pg) => pg.key !== effectiveTargetKey))
          }
        },
      })

      projectSortablesMap.current.set(group.key, sortable)
    }

    return () => {
      projectSortablesMap.current.forEach((s) => s.destroy())
      projectSortablesMap.current.clear()
    }
  }, [groups, isSearchActive, sortMode])

  // ─── Group drag highlight ──────────────────────────────────────────────────
  function handleGroupDragEnter(e: React.DragEvent, key: string) {
    if (!isDraggingProjectRef.current) return
    e.stopPropagation()
    dragCounters.current[key] = (dragCounters.current[key] ?? 0) + 1
    dragOverGroupKeyRef.current = key
    setDragOverGroupKey(key)
  }

  function handleGroupDragLeave(e: React.DragEvent, key: string) {
    if (!isDraggingProjectRef.current) return
    dragCounters.current[key] = Math.max((dragCounters.current[key] ?? 1) - 1, 0)
    if (dragCounters.current[key] === 0) {
      setDragOverGroupKey((prev) => (prev === key ? null : prev))
      if (dragOverGroupKeyRef.current === key) dragOverGroupKeyRef.current = null
    }
  }

  // ─── File drag (from OS) ──────────────────────────────────────────────────
  function handleContainerFileDragEnter(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    if (fileAnyDragActive) return
    setFileAnyDragActive(true)
  }

  function handleContainerFileDragLeave(e: React.DragEvent) {
    if (!fileAnyDragActive) return
    const container = sidebarRef.current
    const related = e.relatedTarget as Node | null
    if (container && related && container.contains(related)) return
    resetFileDragState()
  }

  function handleContainerFileDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  function resetFileDragState() {
    fileDragCounters.current = {}
    noteFavDragCounters.current = {}
    setFileAnyDragActive(false)
    setFileDragTargetId(null)
    setNoteFavDragTargetId(null)
    setFileDragHoverGroupKey(null)
  }

  function handleProjectFileDragEnter(e: React.DragEvent, projectId: string) {
    if (!e.dataTransfer.types.includes('Files')) return
    fileDragCounters.current[projectId] = (fileDragCounters.current[projectId] ?? 0) + 1
    setFileDragTargetId(projectId)
  }

  function handleProjectFileDragLeave(projectId: string) {
    fileDragCounters.current[projectId] = Math.max((fileDragCounters.current[projectId] ?? 1) - 1, 0)
    if (fileDragCounters.current[projectId] === 0) {
      setFileDragTargetId((prev) => (prev === projectId ? null : prev))
    }
  }

  function handleProjectFileDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.stopPropagation()
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  async function handleProjectFileDrop(e: React.DragEvent, projectId: string) {
    e.preventDefault()
    e.stopPropagation()
    resetFileDragState()
    const files = Array.from(e.dataTransfer.files)
    const created = await Promise.all(
      files.map((file) => {
        const base = file.name
        const ext = base.includes('.') ? base.slice(base.lastIndexOf('.')) : ''
        const name = ext ? base.slice(0, base.lastIndexOf('.')) : base
        return createResource({ projectId, type: 'unassigned', name, addedViaWatcher: true, filePath: api.getPathForFile(file) })
      }),
    )
    const ui = useUIStore.getState()
    // Ensure unassigned group is visible before the flash scroll runs
    const collapsed = ui.collapsedTypeGroups[projectId] ?? []
    if (collapsed.includes('unassigned')) {
      ui.collapseAllTypeGroups(projectId, collapsed.filter((t) => t !== 'unassigned'))
    }
    ui.setPendingDropFlashIds(created.map((r) => r.id))
    ui.setActivePage({ type: 'project', projectId })
  }

  // ─── Note-fav file drag ───────────────────────────────────────────────────
  function handleNoteFavDragEnter(e: React.DragEvent, resourceId: string) {
    if (!e.dataTransfer.types.includes('Files')) return
    noteFavDragCounters.current[resourceId] = (noteFavDragCounters.current[resourceId] ?? 0) + 1
    setNoteFavDragTargetId(resourceId)
  }

  function handleNoteFavDragLeave(resourceId: string) {
    noteFavDragCounters.current[resourceId] = (noteFavDragCounters.current[resourceId] ?? 1) - 1
    if ((noteFavDragCounters.current[resourceId] ?? 0) <= 0) {
      noteFavDragCounters.current[resourceId] = 0
      setNoteFavDragTargetId((prev) => (prev === resourceId ? null : prev))
    }
  }

  function handleNoteFavDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.stopPropagation()
    e.preventDefault()
    e.dataTransfer.dropEffect = 'link'
  }

  async function handleNoteFavDrop(e: React.DragEvent, resource: Resource) {
    e.stopPropagation()
    e.preventDefault()
    resetFileDragState()

    const files = Array.from(e.dataTransfer.files)
    if (!files.length) return

    const typeDef = types.find((t) => t.id === resource.type)
    const linkedFilesField = typeDef?.fields.find((f) => f.type === 'linked_files')
    if (!linkedFilesField) return

    const extraKey = `${resource.type}__${linkedFilesField.key}`
    let existing: Array<{ path: string; kind: string }> = []
    try { existing = JSON.parse(resource.extra?.[extraKey] ?? resource.extra?.['linked_paths'] ?? '[]') } catch {}

    const existingPaths = new Set(existing.map((lp) => lp.path))
    const newEntries = files
      .map((f) => ({ path: api.getPathForFile(f), kind: f.name.includes('.') ? 'file' : 'folder' }))
      .filter((e) => !existingPaths.has(e.path))

    if (newEntries.length) {
      await updateResource(resource.id, {
        extra: { ...resource.extra, [extraKey]: JSON.stringify([...existing, ...newEntries]) },
      })
    }
    const ui = useUIStore.getState()
    // Ensure the resource's type group is expanded so the card is visible after navigation
    const collapsed = ui.collapsedTypeGroups[resource.projectId] ?? []
    if (collapsed.includes(resource.type)) {
      ui.collapseAllTypeGroups(resource.projectId, collapsed.filter((t) => t !== resource.type))
    }
    // Mirror executeSingleClick: navigate, select, touch, scroll card into view
    ui.setActivePage({ type: 'project', projectId: resource.projectId })
    ui.selectResource(resource.id)
    api.touchResource(resource.id)
    // After CollapsePanel animation (220ms): scroll card into view + card flash
    const fieldKey = linkedFilesField.key
    const resourceId = resource.id
    setTimeout(() => {
      ui.setAnimationTarget({ resourceId, matchedFields: [], trigger: Date.now(), fromSearch: false })
    }, 260)
    // After card flash (600ms): flash the linked_files field in MetadataPanel
    setTimeout(() => {
      ui.setAnimationTarget({ resourceId, matchedFields: [fieldKey], trigger: Date.now(), fromSearch: true })
    }, 860)
  }

  // ─── Project expand / favourites ──────────────────────────────────────────
  async function expandProject(projectId: string) {
    if (expandedProjects.includes(projectId)) return
    setExpandedProjects((prev) => [...prev, projectId])
    if (!resourcesByProject[projectId]) {
      const favs = await api.getFavouritesByProject(projectId)
      setSidebarFavourites((prev) => ({ ...prev, [projectId]: favs }))
    }
  }

  function collapseProject(projectId: string) {
    setExpandedProjects((prev) => prev.filter((id) => id !== projectId))
  }

  // ─── Project click ────────────────────────────────────────────────────────
  async function handleProjectClick(projectId: string) {
    const now = Date.now()
    const last = projectLastClickTime.current[projectId] ?? 0
    const delta = now - last
    projectLastClickTime.current[projectId] = now

    const wasActive = projectId === activeProjectId
    const wasExpanded = expandedProjects.includes(projectId)

    setActivePage({ type: 'project', projectId })
    selectResource(null)

    const favs = sidebarFavourites[projectId]
    const hasFavourites = favs === undefined || favs.length > 0
    if (hasFavourites) await expandProject(projectId)

    if (delta >= RENAME_MIN_DELAY_MS && delta <= RENAME_MAX_DELAY_MS && wasActive) {
      const project = projects.find((p) => p.id === projectId)
      if (project) {
        setEditingProjectId(projectId)
        setProjectRenameValue(project.name)
        setIsNewProject(false)
      }
    } else if (delta > RENAME_MAX_DELAY_MS && wasActive && wasExpanded) {
      collapseProject(projectId)
    }
  }

  async function handleChevronClick(e: React.MouseEvent, projectId: string) {
    e.stopPropagation()
    if (expandedProjects.includes(projectId)) {
      collapseProject(projectId)
    } else {
      await expandProject(projectId)
    }
  }

  // ─── Favourite clicks ─────────────────────────────────────────────────────
  function executeSingleClick(resource: Resource) {
    setActivePage({ type: 'project', projectId: resource.projectId })
    selectResource(resource.id)
    api.touchResource(resource.id)
    setAnimationTarget({ resourceId: resource.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
  }

  function executeDoubleClick(resource: Resource) {
    const typeDef = types.find((t) => t.id === resource.type)
    const openKey = typeDef?.openFieldKey
    const openField = openKey ? typeDef?.fields.find((f) => f.key === openKey) : undefined
    const value = openKey === 'content'
      ? resource.content
      : openKey ? (resource.extra?.[`${resource.type}__${openKey}`] ?? resource.extra?.[openKey] ?? '') : ''
    if (openField?.type === 'path' && value) {
      api.openPath(value)
    } else if (openField?.type === 'url' && value) {
      if (!value.startsWith('http://') && !value.startsWith('https://')) {
        useUIStore.getState().showCopyNotification('URL must start with http:// or https://', 'warning')
      } else {
        api.openExternal(value)
      }
    } else {
      executeSingleClick(resource)
    }
  }

  function handleFavouriteClick(resource: Resource) {
    const id = resource.id
    if (favClickTimers.current[id]) {
      clearTimeout(favClickTimers.current[id])
      delete favClickTimers.current[id]
      executeDoubleClick(resource)
      return
    }
    executeSingleClick(resource)
    favClickTimers.current[id] = setTimeout(() => {
      delete favClickTimers.current[id]
    }, DBL_CLICK_MS)
  }

  function handleFavouriteContextMenu(e: React.MouseEvent, resource: Resource) {
    e.preventDefault()
    e.stopPropagation()
    const typeDef = types.find((t) => t.id === resource.type)
    const openKey = typeDef?.openFieldKey
    const openField = openKey ? typeDef?.fields.find((f) => f.key === openKey) : undefined
    const openValue = !openKey ? '' : openKey === 'content'
      ? resource.content
      : (resource.extra?.[`${resource.type}__${openKey}`] ?? resource.extra?.[openKey] ?? '')

    const items: MenuItemDef[] = []

    if (openKey && openField) {
      items.push({
        kind: 'action',
        label: 'Open',
        onClick: async () => {
          if (!openValue) { useUIStore.getState().showCopyNotification('No path or URL set', 'warning'); return }
          if (openField.type === 'path') {
            const result = await api.openPath(openValue)
            if (result && 'error' in result) useUIStore.getState().showCopyNotification(result.error, 'warning')
          } else if (openField.type === 'url') {
            if (!openValue.startsWith('http://') && !openValue.startsWith('https://')) {
              useUIStore.getState().showCopyNotification('URL must start with http:// or https://', 'warning'); return
            }
            const result = await api.openExternal(openValue)
            if (result && 'error' in result) useUIStore.getState().showCopyNotification(result.error, 'warning')
          }
        },
      })
      items.push({ kind: 'separator' })
    }

    items.push(
      { kind: 'action', label: 'Edit', onClick: () => useUIStore.getState().setEditingResource(resource.id) },
      { kind: 'separator' },
      { kind: 'action', label: resource.isFavourite ? 'Remove from favourites' : 'Add to favourites', onClick: () => { void useResourceStore.getState().toggleFavourite(resource.id) } },
      { kind: 'separator' },
      { kind: 'action', label: 'Delete', danger: true, onClick: () => dispatchAction('confirmDelete', resource.id, { name: resource.name }) },
    )

    openMenu(e, items)
  }

  // ─── Project rename ───────────────────────────────────────────────────────
  async function confirmProjectRename() {
    if (!editingProjectId) return
    const trimmed = projectRenameValue.trim()
    const id = editingProjectId
    const isNew = isNewProject
    setEditingProjectId(null)
    setIsNewProject(false)
    if (!trimmed) {
      if (isNew) await deleteProject(id)
      return
    }
    await updateProject(id, { name: trimmed })
  }

  async function cancelProjectRename() {
    if (!editingProjectId) return
    const id = editingProjectId
    const isNew = isNewProject
    setEditingProjectId(null)
    setIsNewProject(false)
    if (isNew) await deleteProject(id)
  }

  // ─── Group rename ─────────────────────────────────────────────────────────
  async function confirmGroupRename() {
    if (!editingGroupKey) return
    const trimmed = groupRenameValue.trim()
    const key = editingGroupKey
    const isNew = isNewGroup
    const currentGroup = groups.find((g) => g.key === key)
    setEditingGroupKey(null)
    setIsNewGroup(false)

    if (!trimmed) {
      if (isNew && key.startsWith('__pending__')) {
        setPendingGroups((prev) => prev.filter((pg) => pg.key !== key))
      }
      return
    }

    if (key.startsWith('__pending__')) {
      await api.createGroup(trimmed)
      setPendingGroups((prev) => prev.filter((pg) => pg.key !== key))
    } else if (key !== '__ungrouped__' && currentGroup && currentGroup.name !== trimmed) {
      if (currentGroup.id) {
        await api.renameGroup(currentGroup.id, trimmed)
      }
    }
  }

  function cancelGroupRename() {
    if (!editingGroupKey) return
    const key = editingGroupKey
    const isNew = isNewGroup
    setEditingGroupKey(null)
    setIsNewGroup(false)
    if (isNew && key.startsWith('__pending__')) {
      setPendingGroups((prev) => prev.filter((pg) => pg.key !== key))
    }
  }

  function cancelEditGroup() {
    setEditGroupTarget(null)
  }

  // ─── Group delete ─────────────────────────────────────────────────────────
  async function executeDeleteGroup(deleteProjects: boolean) {
    if (!deleteGroupTarget) return
    if (deleteGroupTarget.id) {
      await api.deleteGroup(deleteGroupTarget.id, deleteProjects)
    } else {
      setPendingGroups((prev) => prev.filter((pg) => pg.key !== deleteGroupTarget.key))
    }
    setDeleteGroupTarget(null)
  }

  // ─── Project delete ───────────────────────────────────────────────────────
  async function handleDeleteProjectConfirm() {
    if (!deleteProjectConfirmId) return
    const id = deleteProjectConfirmId
    setDeleteProjectConfirmId(null)
    await deleteProject(id)
    if (typeof activePage === 'object' && activePage.type === 'project' && activePage.projectId === id) {
      setActivePage('home')
    }
  }

  // ─── Context menu actions ─────────────────────────────────────────────────
  function handleContainerContextMenu(e: React.MouseEvent) {
    e.preventDefault()
    openMenu(e, [
      { kind: 'action', label: 'New group', onClick: () => handleNewGroup() },
      { kind: 'action', label: 'New project', onClick: () => handleNewProject('') },
      { kind: 'separator' },
      { kind: 'action', label: 'Expand all', onClick: () => handleExpandAll() },
      { kind: 'action', label: 'Collapse all', onClick: () => handleCollapseAll() },
    ])
  }

  function handleGroupHeaderContextMenu(e: React.MouseEvent, group: Group) {
    e.preventDefault()
    e.stopPropagation()
    if (group.key === '__ungrouped__') {
      openMenu(e, [
        { kind: 'action', label: 'New group', onClick: () => handleNewGroup() },
        { kind: 'action', label: 'New project', onClick: () => handleNewProject('') },
        { kind: 'separator' },
        { kind: 'action', label: 'Expand all', onClick: () => handleExpandAll() },
        { kind: 'action', label: 'Collapse all', onClick: () => handleCollapseAll() },
      ])
      return
    }
    openMenu(e, [
      { kind: 'action', label: `New project in ${group.name}`, onClick: () => handleNewProject(group.name) },
      { kind: 'separator' },
      { kind: 'action', label: 'Rename', onClick: () => { setEditingGroupKey(group.key); setGroupRenameValue(group.name); setIsNewGroup(false) } },
      { kind: 'action', label: 'Edit group', onClick: () => {
        const dbGroup = dbGroups.find((g) => g.name === group.name)
        if (!dbGroup) return
        setEditGroupTarget({ key: group.key, id: dbGroup.id, name: group.name, tags: dbGroup.tags })
      }},
      { kind: 'separator' },
      { kind: 'action', label: 'Delete group', danger: true, onClick: () => setDeleteGroupTarget({
        key: group.key,
        id: group.id,
        name: group.name,
        projectIds: group.projects.map((p) => p.id),
      })},
    ])
  }

  function handleProjectContextMenu(e: React.MouseEvent, projectId: string) {
    e.preventDefault()
    e.stopPropagation()
    const project = projects.find((p) => p.id === projectId)
    if (!project) return
    openMenu(e, [
      { kind: 'action', label: 'Rename', onClick: () => { setEditingProjectId(projectId); setProjectRenameValue(project.name); setIsNewProject(false) } },
      { kind: 'separator' },
      { kind: 'action', label: project.isFavourite ? 'Remove from favourites' : 'Add to favourites', onClick: async () => {
        await api.toggleProjectFavourite(projectId)
        const updated = await api.getProjectById(projectId)
        if (updated) useProjectStore.getState().patchProject(updated)
      }},
      { kind: 'separator' },
      { kind: 'action', label: 'Edit project', onClick: () => useUIStore.getState().setEditingProject(projectId) },
      { kind: 'separator' },
      { kind: 'action', label: 'Delete project', danger: true, onClick: () => dispatchAction('confirmDeleteProject', projectId, { name: project.name }) },
    ])
  }

  // ─── Group/project create helpers ─────────────────────────────────────────
  function generateUniqueGroupName(): string {
    const existing = new Set([...groups.map((g) => g.name), ...pendingGroups.map((pg) => pg.name)])
    let name = 'New Group'
    let n = 2
    while (existing.has(name)) name = `New Group (${n++})`
    return name
  }

  function generateUniqueProjectName(): string {
    const existing = new Set(projects.map((p) => p.name))
    let name = 'New Project'
    let n = 2
    while (existing.has(name)) name = `New Project (${n++})`
    return name
  }

  function handleNewGroup() {
    const name = generateUniqueGroupName()
    const key = `__pending__${Date.now()}`
    setPendingGroups((prev) => [...prev, { key, name }])
    setCollapsed((prev) => ({ ...prev, [key]: false }))
    setEditingGroupKey(key)
    setGroupRenameValue(name)
    setIsNewGroup(true)
  }

  async function handleNewProject(groupName: string) {
    const targetKey = groupName || '__ungrouped__'
    setCollapsed((prev) => {
      const next = { ...prev, [targetKey]: false }
      saveCollapsed(next)
      return next
    })
    const name = generateUniqueProjectName()
    const created = await createProject({ name, description: '', color: DEFAULT_COLOR, groupName, projectTags: [] })
    setSidebarFavourites((prev) => ({ ...prev, [created.id]: [] }))
    if (groupName) {
      setPendingGroups((prev) => prev.filter((pg) => pg.name !== groupName))
    }
    setEditingProjectId(created.id)
    setProjectRenameValue(name)
    setIsNewProject(true)
  }

  function handleExpandAll() {
    const next: Record<string, boolean> = {}
    for (const g of groups) next[g.key] = false
    setCollapsed(next)
    saveCollapsed(next)
  }

  function handleCollapseAll() {
    const next: Record<string, boolean> = {}
    for (const g of groups) next[g.key] = true
    setCollapsed(next)
    saveCollapsed(next)
  }

  function handleProjectCreated(project: Project) {
    setShowProjectForm(false)
    setActivePage({ type: 'project', projectId: project.id })
  }

  // ─── Render group item ────────────────────────────────────────────────────
  function renderGroupItem(group: Group) {
    const isCollapsed = isGroupCollapsed(group.key)
    const label = group.name || 'Ungrouped'
    const isDragging = dragProjectId !== null
    const draggedProject = isDragging ? projects.find((p) => p.id === dragProjectId) : null
    const isDropTarget = dragOverGroupKey === group.key
    const alreadyInGroup = draggedProject
      ? (group.key === '__ungrouped__' ? draggedProject.groupName === '' : draggedProject.groupName === group.name)
      : false
    const isCurrentGroup = isDragging && alreadyInGroup && !isDropTarget

    let headerStyle: React.CSSProperties
    if (isDropTarget) {
      headerStyle = {
        backgroundColor: 'color-mix(in srgb, var(--clr-accent-info) 22%, transparent)',
        outline: '2px solid var(--clr-accent-info)',
        outlineOffset: '-2px',
        color: 'var(--clr-text-primary)',
      }
    } else if (isCurrentGroup) {
      // outline instead of border so height stays fixed (border causes layout shift → jitter at group edges)
      headerStyle = {
        outline: '2px solid var(--clr-accent-attention)',
        outlineOffset: '-2px',
        backgroundColor: 'color-mix(in srgb, var(--clr-accent-attention) 10%, transparent)',
      }
    } else {
      headerStyle = {}
    }

    return (
      <div
        key={group.key}
        onDragOver={(e) => { if (isDraggingProjectRef.current) e.preventDefault() }}
        onDragEnter={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          setFileDragHoverGroupKey(group.key)
          if (fileDragExpandGroupTimerRef.current !== null) {
            clearTimeout(fileDragExpandGroupTimerRef.current)
          }
          if (collapsed[group.key] ?? true) {
            const key = group.key
            fileDragExpandGroupTimerRef.current = setTimeout(() => {
              fileDragExpandGroupTimerRef.current = null
              setCollapsed((prev) => {
                if (!(prev[key] ?? true)) return prev
                const next = { ...prev, [key]: false }
                saveCollapsed(next)
                return next
              })
            }, 700)
          }
        }}
        onDragLeave={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          const related = e.relatedTarget as Node | null
          if (related && (e.currentTarget as HTMLElement).contains(related)) return
          setFileDragHoverGroupKey((prev) => (prev === group.key ? null : prev))
          if (fileDragExpandGroupTimerRef.current !== null) {
            clearTimeout(fileDragExpandGroupTimerRef.current)
            fileDragExpandGroupTimerRef.current = null
          }
        }}
        style={{
          ...(isDropTarget ? { background: 'color-mix(in srgb, var(--clr-accent-info) 9%, transparent)', boxShadow: 'inset 2px 0 0 color-mix(in srgb, var(--clr-accent-info) 55%, transparent)' } : {}),
          ...(fileAnyDragActive && isCollapsed
            ? fileDragHoverGroupKey === group.key
              ? { outline: '1px solid color-mix(in srgb, var(--clr-text-primary) 28%, transparent)', outlineOffset: '-1px', backgroundColor: 'color-mix(in srgb, var(--clr-text-primary) 4%, transparent)', transition: 'outline-color 120ms ease, background-color 120ms ease' }
              : { outline: '1px dashed color-mix(in srgb, var(--clr-text-primary) 10%, transparent)', outlineOffset: '-1px', transition: 'outline-color 120ms ease' }
            : {}),
        }}
      >
        {/* Group header */}
        {editingGroupKey === group.key ? (
          <div
            className="flex items-center gap-1.5 px-3 py-[5px]"
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
          >
            <ChevronIcon size={11} color="var(--clr-text-dim)" transition={false} />
            <input
              ref={groupRenameInputRef}
              value={groupRenameValue}
              onChange={(e) => setGroupRenameValue(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') confirmGroupRename()
                if (e.key === 'Escape') cancelGroupRename()
              }}
              onBlur={confirmGroupRename}
              className="flex-1 bg-gray-900 border border-blue-500 px-1 py-0 text-xs text-gray-100 focus:outline-none"
            />
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              const key = group.key
              if (groupClickTimers.current[key]) {
                // double-click detected
                clearTimeout(groupClickTimers.current[key])
                delete groupClickTimers.current[key]
                if (group.id) {
                  if (!isSearchActive) {
                    setCollapsed((prev) => {
                      const next: Record<string, boolean> = { ...prev }
                      for (const g of groups) next[g.key] = true
                      next[key] = false
                      saveCollapsed(next)
                      return next
                    })
                  }
                  setActiveGroupId(group.id)
                  setActivePage('home')
                }
                return
              }
              if (isSearchActive) {
                // Panel is frozen during search — only arm double-click detection, no expand/collapse
                if (group.id) {
                  groupClickTimers.current[key] = setTimeout(() => {
                    delete groupClickTimers.current[key]
                  }, 225)
                }
                return
              }
              if (group.projects.length === 0) return
              if (!isGroupCollapsed(key) && group.id) {
                // Expanded + navigable — defer collapse to absorb potential double-click
                groupClickTimers.current[key] = setTimeout(() => {
                  delete groupClickTimers.current[key]
                  toggleGroupCollapsed(key)
                }, 225)
              } else {
                // Collapsed or no navigation target — expand immediately
                toggleGroupCollapsed(key)
                if (group.id) {
                  groupClickTimers.current[key] = setTimeout(() => {
                    delete groupClickTimers.current[key]
                  }, 225)
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                if (group.projects.length > 0) toggleGroupCollapsed(group.key)
              }
            }}
            onContextMenu={(e) => handleGroupHeaderContextMenu(e, group)}
            data-group-key={group.key}
            onDragEnter={(e) => handleGroupDragEnter(e, group.key)}
            onDragLeave={(e) => handleGroupDragLeave(e, group.key)}
            onDragOver={(e) => { if (isDraggingProjectRef.current) e.preventDefault() }}
            className={`group-drag-handle relative w-full flex items-center gap-1.5 px-3 py-[5px] text-left cursor-pointer select-none ${
              group.projects.length > 0 && !fileAnyDragActive ? 'hover:bg-[var(--clr-hover-bg-subtle)]' : ''
            }`}
            style={{
              ...headerStyle,
              opacity: fileAnyDragActive ? (isCollapsed && fileDragHoverGroupKey === group.key ? 0.92 : 0.7) : 1,
              pointerEvents: fileAnyDragActive ? 'none' : undefined,
            }}
            title="Drag to reorder"
          >
            {group.projects.length > 0 ? (
              <ChevronIcon size={11} color="var(--clr-text-dim)" direction={isCollapsed ? 'right' : 'down'} />
            ) : (
              <span className="flex-shrink-0" style={{ width: '11px', display: 'inline-block' }} />
            )}
            <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider truncate flex-1" onMouseEnter={setTitleIfTruncated}>
              {label}
            </span>
            {isDropTarget ? (
              <span className="text-xs text-blue-400 font-medium truncate" style={{ maxWidth: '55%' }}>
                {alreadyInGroup
                  ? 'Already here'
                  : group.key === '__ungrouped__'
                    ? 'Drop to ungroup'
                    : `→ ${label}`}
              </span>
            ) : isCurrentGroup ? (
              <span className="text-xs text-amber-400 flex-shrink-0 font-medium">current</span>
            ) : fileAnyDragActive && isCollapsed ? (
              <span
                className="text-micro flex-shrink-0 font-medium"
                style={{ color: fileDragHoverGroupKey === group.key ? 'var(--clr-text-secondary)' : 'var(--clr-text-dim)' }}
              >
                {fileDragHoverGroupKey === group.key ? '↓ expand' : '+ files'}
              </span>
            ) : group.projects.length > 0 ? (
              <CountBadge count={group.projects.length} size="sm" />
            ) : null}
          </div>
        )}

        {/* Project items */}
        <CollapsePanel open={!isCollapsed}>
          <div
            data-group-key={group.key}
            data-group-name={group.name}
            ref={(el) => {
              if (el) projectListRefs.current.set(group.key, el)
              else projectListRefs.current.delete(group.key)
            }}
          >
            {group.projects.map((p) => renderProjectItem(p))}
          </div>
        </CollapsePanel>
      </div>
    )
  }

  // ─── Render project item ──────────────────────────────────────────────────
  function renderProjectItem(p: Project) {
    const isActive = p.id === activeProjectId
    const isBeingDragged = p.id === dragProjectId
    const favs = sidebarFavourites[p.id] ?? []
    const hasFavourites = sidebarFavourites[p.id] === undefined || favs.length > 0

    // During search: show only favs that match the active terms, and auto-expand if any do
    const matchingFavs = (isSearchActive && allPhraseTerms.length > 0)
      ? favs.filter((r) => allPhraseTerms.some((t) => r.name.toLowerCase().includes(t.toLowerCase())))
      : favs
    const displayFavs = isSearchActive ? matchingFavs : favs
    const isExpanded = expandedProjects.includes(p.id) || (isSearchActive && matchingFavs.length > 0)
    const isFileTarget = fileDragTargetId === p.id

    const indicator = hasFavourites ? (
      <button
        onClick={(e) => handleChevronClick(e, p.id)}
        className="flex-shrink-0 flex items-center justify-center transition-none"
        style={{ paddingTop: '6px', paddingBottom: '6px', width: '13px' }}
        title={isExpanded ? 'Collapse' : 'Expand favourites'}
        aria-label={isExpanded ? `Collapse ${p.name} favourites` : `Expand ${p.name} favourites`}
      >
        <ChevronIcon size={10} direction={isExpanded ? 'down' : 'right'} color={p.color} />
      </button>
    ) : (
      <span
        className="flex-shrink-0 flex items-center justify-center"
        style={{ width: '13px' }}
      >
        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} />
      </span>
    )

    if (editingProjectId === p.id) {
      return (
        <div
          key={p.id}
          data-id={p.id}
          className="flex items-center gap-1.5 pl-6 pr-3 py-[5px] border-l-2 border-blue-400"
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
        >
          {indicator}
          <input
            ref={projectRenameInputRef}
            value={projectRenameValue}
            onChange={(e) => setProjectRenameValue(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') confirmProjectRename()
              if (e.key === 'Escape') cancelProjectRename()
            }}
            onBlur={confirmProjectRename}
            className="flex-1 bg-gray-900 border border-blue-500 px-1 py-0 text-sm text-gray-100 focus:outline-none min-w-0"
          />
        </div>
      )
    }

    return (
      <div key={p.id} data-id={p.id}>
        {/* Project row */}
        <div
          className={`relative flex items-center gap-1.5 pl-6 ${
            !fileAnyDragActive
              ? isActive
                ? 'border-l-2 border-transparent bg-[var(--clr-selected-bg)]'
                : 'border-l-2 border-transparent hover:bg-[var(--clr-hover-bg)]'
              : ''
          }`}
          style={
            fileAnyDragActive
              ? {
                  margin: '2px 3px',
                  outline: isFileTarget ? `1.5px solid ${p.color}` : `1px dashed ${p.color}55`,
                  outlineOffset: '-1px',
                  backgroundColor: isFileTarget ? `${p.color}28` : `${p.color}0D`,
                  opacity: isBeingDragged ? 0.4 : 1,
                  transition: 'outline-color 120ms ease, background-color 120ms ease',
                }
              : { opacity: isBeingDragged ? 0.4 : 1 }
          }
          onDragEnter={(e) => handleProjectFileDragEnter(e, p.id)}
          onDragLeave={() => handleProjectFileDragLeave(p.id)}
          onDragOver={handleProjectFileDragOver}
          onDrop={(e) => handleProjectFileDrop(e, p.id)}
        >
          {indicator}

          <button
            type="button"
            onClick={() => !fileAnyDragActive && handleProjectClick(p.id)}
            onContextMenu={(e) => handleProjectContextMenu(e, p.id)}
            className="flex-1 flex items-center text-xs text-left min-w-0 transition-none"
            style={{
              paddingRight: '12px',
              paddingTop: '6px',
              paddingBottom: '6px',
              color: isActive && !fileAnyDragActive ? 'var(--clr-text-primary)' : 'var(--clr-text-secondary)',
            }}
          >
            <span className="truncate flex-1" style={{ color: fileAnyDragActive ? 'var(--clr-text-secondary)' : undefined }} onMouseEnter={setTitleIfTruncated}>
              {p.name}
            </span>
            {fileAnyDragActive && (
              <span
                className="text-micro flex-shrink-0 font-medium"
                style={{ color: isFileTarget ? p.color : 'var(--clr-border-faint)' }}
              >
                {isFileTarget ? '↓ drop' : '+ files'}
              </span>
            )}
          </button>
        </div>

        {/* Expanded favourites */}
        <CollapsePanel open={isExpanded}>
          <div>
            {displayFavs.map((r) => {
              const typeColorDef = types.find((t) => t.id === r.type)
              const typeColor = typeColorDef?.color ?? RESOURCE_TYPE_COLORS[r.type] ?? DEFAULT_TYPE_COLOR
              const hasLinkedFiles = !!(typeColorDef?.fields.some((f) => f.type === 'linked_files'))
              const isNoteFavTarget = noteFavDragTargetId === r.id
              const fileDragHighlight = fileAnyDragActive && hasLinkedFiles

              const noteFavDragProps = hasLinkedFiles ? {
                onDragEnter: (e: React.DragEvent) => handleNoteFavDragEnter(e, r.id),
                onDragLeave: () => handleNoteFavDragLeave(r.id),
                onDragOver: handleNoteFavDragOver,
                onDrop: (e: React.DragEvent) => handleNoteFavDrop(e, r),
              } : {}

              return (
                <button
                  key={r.id}
                  onClick={() => handleFavouriteClick(r)}
                  onContextMenu={(e) => handleFavouriteContextMenu(e, r)}
                  {...noteFavDragProps}
                  className={`w-full flex items-center gap-1.5 pl-10 pr-3 py-[4px] text-left transition-none ${!fileDragHighlight ? 'hover:bg-[var(--clr-hover-bg-subtle)]' : ''}`}
                  style={fileDragHighlight ? {
                    margin: '1px 3px',
                    outline: isNoteFavTarget ? `1.5px solid ${typeColor}` : `1px dashed ${typeColor}55`,
                    outlineOffset: '-1px',
                    backgroundColor: isNoteFavTarget ? `${typeColor}28` : `${typeColor}0D`,
                    transition: 'outline-color 120ms ease, background-color 120ms ease',
                  } : undefined}
                >
                  <StarIcon size={10} filled color={typeColor} />

                  <span className="text-xs truncate flex-1 text-gray-400" onMouseEnter={setTitleIfTruncated}>{r.name}</span>
                  {fileDragHighlight && (
                    <span
                      className="text-micro flex-shrink-0 font-medium"
                      style={{ color: isNoteFavTarget ? typeColor : 'var(--clr-border-faint)' }}
                    >
                      {isNoteFavTarget ? '↓ drop' : '+ files'}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </CollapsePanel>
      </div>
    )
  }

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div
      ref={sidebarRef}
      className="flex flex-col w-full bg-gray-800 h-full"
      style={{
        borderRight: fileAnyDragActive ? `1.5px dashed color-mix(in srgb, var(--clr-project-default) 38%, transparent)` : '1px solid var(--clr-border)',
        transition: 'border 150ms ease',
      }}
      onDragEnter={handleContainerFileDragEnter}
      onDragLeave={handleContainerFileDragLeave}
      onDragOver={handleContainerFileDragOver}
      onDrop={(e) => {
        if (!fileAnyDragActive) return
        e.preventDefault()
        resetFileDragState()
      }}
    >
      {menuNode}

      {/* Sidebar header: date/time + collapse toggle */}
      <div className="relative flex items-center h-9 px-2 border-b border-gray-700 flex-shrink-0">
        <div
          className="absolute inset-y-0 left-2 flex items-center pointer-events-none"
          style={{ opacity: sidebarCollapsed ? 0 : 1, transition: 'opacity 220ms cubic-bezier(0.4, 0, 0.2, 1)' }}
        >
          <SidebarClock />
        </div>
        <button
          onClick={onToggle}
          className={`${sidebarCollapsed ? 'mx-auto' : 'ml-auto'} flex items-center justify-center w-7 h-7 text-gray-500 hover:text-gray-300 hover:bg-[var(--clr-hover-bg)] transition-none`}
          style={{ borderRadius: 'var(--border-radius-sm)' }}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!sidebarCollapsed}
        >
          <ChevronIcon direction={sidebarCollapsed ? 'right' : 'left'} size={13} color="currentColor" />
        </button>
      </div>

      {/* Nav items — icon fixed at px-3; label fades with sidebar width */}
      <nav className="flex flex-col pt-2">
        <NavItem icon={<HomeIcon size={13} />} label="Home" active={isHome} onClick={() => { setActiveGroupId(null); dispatchHomeNav('fresh'); setActivePage('home') }} collapsed={sidebarCollapsed} />
        <NavItem icon={<LayersIcon size={13} />} label="Resource Types" active={isTypes} onClick={() => { setActiveGroupId(null); setActivePage('types') }} collapsed={sidebarCollapsed} />
        <NavItem icon={<TagIcon size={13} />} label="All Tags" active={isAllTags} onClick={() => { setActiveGroupId(null); setActivePage('allTags') }} collapsed={sidebarCollapsed} />
        <NavItem icon={<ActivityIcon size={13} />} label="Watcher" active={isWatcher} onClick={() => { setActiveGroupId(null); setActivePage('watcher') }} badge={watcherBadge} badgeVariant="attention" collapsed={sidebarCollapsed} />
      </nav>

      <div
        style={{
          opacity: sidebarCollapsed ? 0 : 1,
          transition: 'opacity 220ms cubic-bezier(0.4, 0, 0.2, 1)',
          pointerEvents: sidebarCollapsed ? 'none' : 'auto',
          flexShrink: 0,
        }}
      >
        <div className="border-t border-gray-700 my-2 mx-3" />
        {/* Search bar */}
        <div className="px-2 mb-1">
        <div className="relative">
          <div
            className="flex flex-wrap items-center gap-1 bg-gray-900 border border-gray-700 focus-within:border-gray-500 px-1.5 py-1 min-h-[26px] cursor-text"
            style={{ borderRadius: 'var(--border-radius-md)' }}
            onClick={() => searchInputRef.current?.focus()}
          >
            <SearchIcon size={11} color="var(--clr-text-dim)" />
            {searchChips.map((chip, i) => {
              const chipLabel = chip.type === 'tag' ? `#${chip.value}` : chip.value
              const CHIP_MAX = 18
              const chipTruncated = chipLabel.length > CHIP_MAX
              const chipDisplay = chipTruncated ? chipLabel.slice(0, CHIP_MAX) + '…' : chipLabel
              return (
              <span
                key={i}
                ref={(el) => { chipRefs.current[i] = el }}
                tabIndex={-1}
                title={chipTruncated ? chip.value : undefined}
                className={`flex items-center gap-0.5 text-micro px-1.5 py-0 leading-[18px] flex-shrink-0 cursor-default ${
                  chip.type === 'phrase'
                    ? 'bg-blue-900/70 text-blue-200 border border-blue-700/70'
                    : 'bg-purple-900/70 text-purple-200 border border-purple-700/70'
                } ${focusedChipIdx === i ? 'outline outline-1 outline-blue-400' : ''}`}
                style={{ borderRadius: 'var(--border-radius-sm)' }}
                onFocus={() => setFocusedChipIdx(i)}
                onBlur={() => setFocusedChipIdx(-1)}
                onKeyDown={(e) => handleChipKeyDown(e, i)}
                onMouseEnter={() => setHoveredChipIdx(i)}
                onMouseLeave={() => setHoveredChipIdx(-1)}
              >
                {chipDisplay}
                {(hoveredChipIdx === i || focusedChipIdx === i) && (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={`Remove ${chip.type === 'tag' ? `#${chip.value}` : chip.value}`}
                    onMouseDown={(e) => { e.preventDefault(); setSearchChips((prev) => prev.filter((_, j) => j !== i)) }}
                    className="flex items-center justify-center text-gray-400 hover:text-gray-200 ml-0.5 w-3 h-3"
                  >
                    <XIcon size={8} />
                  </button>
                )}
              </span>
              )
            })}
            <input
              ref={searchInputRef}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                if (searchTabCursor >= 0) exitSearchTabMode()
                setSearchDropdownOpen(true)
              }}
              onFocus={() => setSearchDropdownOpen(true)}
              onBlur={() => {
                const capturedSearch = search
                setTimeout(() => {
                  const currentValue = searchInputRef.current?.value ?? ''
                  if (currentValue.trim() && currentValue === capturedSearch) {
                    addPhraseChip(currentValue.trim())
                  }
                  setSearchDropdownOpen(false)
                  exitSearchTabMode()
                }, 225)
              }}
              onKeyDown={handleSearchKeyDown}
              className="flex-1 min-w-[40px] bg-transparent text-xs text-gray-300 placeholder-gray-600 focus:outline-none"
              placeholder={searchChips.length === 0 ? 'Search sidebar…' : ''}
            />
            {(searchChips.length > 0 || search) && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault()
                  setSearchChips([])
                  setSearch('')
                  setSearchDropdownOpen(false)
                  exitSearchTabMode()
                  searchInputRef.current?.focus()
                }}
                className="flex items-center justify-center text-gray-500 hover:text-gray-300 flex-shrink-0 ml-0.5 w-4 h-4"
                title="Clear search"
              >
                <XIcon size={10} />
              </button>
            )}
          </div>
          {searchDropdownOpen && displaySearchSuggestions.length > 0 && (
            <div
              className="absolute z-[var(--z-overlay)] left-0 right-0 bottom-full mb-0.5 bg-gray-800 border border-gray-700 max-h-[84px] overflow-y-auto [scrollbar-gutter:stable]"
              style={{ borderRadius: 'var(--border-radius-md)' }}
            >
              {displaySearchSuggestions.map((name, i) => (
                <button
                  key={name}
                  ref={(el) => { suggestionRefs.current[i] = el }}
                  type="button"
                  onMouseDown={() => addPhraseChip(name)}
                  className={`w-full text-left px-2 py-1 text-xs transition-none ${
                    i === searchTabCursor ? 'bg-[var(--clr-selected-bg)] text-gray-100' : 'text-gray-300 hover:bg-[var(--clr-hover-bg)]'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      </div>

      {/* Sort / collapse toolbar */}
      <div
        style={{
          opacity: sidebarCollapsed ? 0 : 1,
          height: sidebarCollapsed ? 0 : undefined,
          overflow: 'hidden',
          transition: 'opacity 220ms cubic-bezier(0.4, 0, 0.2, 1)',
          pointerEvents: sidebarCollapsed ? 'none' : 'auto',
          flexShrink: 0,
        }}
      >
        <div className="flex items-center gap-1 px-2 pb-1.5" style={{ flexWrap: 'nowrap', minWidth: 0 }}>
          {/* Single expand / collapse all toggle */}
          {(() => {
            const allCollapsed = namedGroups.length > 0 && namedGroups.every((g) => isGroupCollapsed(g.key))
            return (
              <button
                type="button"
                title={allCollapsed ? 'Expand all groups' : 'Collapse all groups'}
                onClick={allCollapsed ? handleExpandAll : handleCollapseAll}
                className="inline-flex items-center justify-center w-6 h-6 text-gray-500 hover:text-gray-300 hover:bg-[var(--clr-hover-bg)] transition-none"
                style={{ borderRadius: 'var(--border-radius-sm)' }}
              >
                <ChevronIcon
                  direction={allCollapsed ? 'right' : 'down'}
                  size={10}
                  color="currentColor"
                  transition={false}
                />
              </button>
            )
          })()}

          <div className="flex-1" />

          {/* Sort mode — icon-only buttons */}
          {([
            { mode: 'custom'   as SortMode, title: 'Custom order (drag to reorder)',        icon: <SortCustomIcon   size={11} /> },
            { mode: 'alpha'    as SortMode, title: 'Sort alphabetically',                   icon: <SortAlphaIcon    size={12} /> },
            { mode: 'frequent' as SortMode, title: 'Sort by project count (most first)',     icon: <SortBarIcon      size={11} /> },
          ]).map(({ mode, title, icon }) => {
            const active = sortMode === mode
            return (
              <button
                key={mode}
                type="button"
                title={title}
                onClick={() => { setSortMode(mode); localStorage.setItem(LS_SORT_KEY, mode) }}
                className="inline-flex items-center justify-center w-6 h-6 flex-shrink-0 transition-none"
                style={{
                  borderRadius: 'var(--border-radius-sm)',
                  color: active ? 'var(--clr-text-primary)' : 'var(--clr-text-dim)',
                  backgroundColor: active ? 'var(--clr-bg-elevated)' : 'transparent',
                  border: `1px solid ${active ? 'var(--clr-border)' : 'transparent'}`,
                }}
              >
                {icon}
              </button>
            )
          })}
        </div>
      </div>

      {/* Project hierarchy */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]"
        onContextMenu={handleContainerContextMenu}
      >
        <div
          style={{
            opacity: sidebarCollapsed ? 0 : 1,
            transition: 'opacity 220ms cubic-bezier(0.4, 0, 0.2, 1)',
            pointerEvents: sidebarCollapsed ? 'none' : 'auto',
          }}
        >
          {/* SortableJS container for named groups */}
          <div ref={groupListRef}>
            {namedGroups.map((group) => {
              const attrs = group.id ? { 'data-id': group.id } : {}
              return (
                <div key={group.key} {...attrs} style={{ marginBottom: '2px' }}>
                  {renderGroupItem(group)}
                </div>
              )
            })}
          </div>

          {/* Ungrouped section — always last, not in SortableJS */}
          {ungroupedSection && (
            <div style={{ marginTop: '2px' }}>
              {renderGroupItem(ungroupedSection)}
            </div>
          )}

          {visibleGroups.length === 0 && isSearchActive && (
            <p className="text-micro text-gray-300 italic px-3 py-2">No results</p>
          )}
        </div>
      </div>

      {/* Bottom actions */}
      <div className="border-t border-gray-700 pt-1 pb-2">
        <div
          style={{
            opacity: sidebarCollapsed ? 0 : 1,
            height: sidebarCollapsed ? 0 : undefined,
            overflow: 'hidden',
            transition: 'opacity 220ms cubic-bezier(0.4, 0, 0.2, 1)',
            pointerEvents: sidebarCollapsed ? 'none' : 'auto',
          }}
        >
          <div className="flex items-center gap-1 px-2 py-1">
            <button
              onClick={handleNewGroup}
              title="New group"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-[5px] text-xs text-gray-400 hover:text-gray-100 hover:bg-[var(--clr-hover-bg)] min-w-0 transition-none"
              style={{ borderRadius: 'var(--border-radius-sm)' }}
            >
              <FolderIcon size={11} color="currentColor" />
              <span className="truncate">Group</span>
            </button>
            <button
              onClick={() => setShowProjectForm(true)}
              title="New project"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-[5px] text-xs text-gray-400 hover:text-gray-100 hover:bg-[var(--clr-hover-bg)] min-w-0 transition-none"
              style={{ borderRadius: 'var(--border-radius-sm)' }}
            >
              <FileIcon size={11} color="currentColor" />
              <span className="truncate">Project</span>
            </button>
          </div>
          <div className="border-t border-gray-700 my-1" />
        </div>
        <NavItem icon={<SettingsIcon size={13} />} label="Settings" active={isSettings} onClick={() => setActivePage('settings')} collapsed={sidebarCollapsed} />
      </div>

      {/* Modals */}
      {showProjectForm && (
        <ProjectForm
          onClose={() => setShowProjectForm(false)}
          onCreated={handleProjectCreated}
        />
      )}

      {deleteGroupTarget && (
        <DeleteGroupConfirm
          groupName={deleteGroupTarget.name}
          projectCount={deleteGroupTarget.projectIds.length}
          onConfirm={executeDeleteGroup}
          onCancel={() => setDeleteGroupTarget(null)}
        />
      )}

      {deleteProjectConfirmId && (() => {
        const proj = projects.find((p) => p.id === deleteProjectConfirmId)
        return proj ? (
          <ConfirmDialog
            title="Delete project"
            message={`Delete "${proj.name}"? All resources in this project will also be deleted. This cannot be undone.`}
            onConfirm={handleDeleteProjectConfirm}
            onCancel={() => setDeleteProjectConfirmId(null)}
          />
        ) : null
      })()}

      {editGroupTarget && (
        <EditGroupModal
          initialName={editGroupTarget.name}
          initialTags={editGroupTarget.tags}
          allGroupTagNames={allGroupTagNames}
          onClose={cancelEditGroup}
          onSave={async (newName, newTags) => {
            if (newName !== editGroupTarget.name) {
              await api.renameGroup(editGroupTarget.id, newName)
            }
            await api.setGroupTags(editGroupTarget.id, newTags)
            setEditGroupTarget(null)
          }}
        />
      )}
    </div>
  )
}
