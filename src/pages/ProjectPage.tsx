import React, { useEffect, useRef, useState } from 'react'
import Sortable from 'sortablejs'
import { useResourceStore } from '../store/resourceStore'
import { useProjectStore } from '../store/projectStore'
import { useUIStore } from '../store/uiStore'
import { useTypeStore } from '../store/typeStore'
import { ResourceCard } from '../components/resources/ResourceCard'
import { ResourceForm } from '../components/resources/ResourceForm'
import { ProjectForm } from '../components/projects/ProjectForm'
import { ConfirmDialog } from '../components/common/ConfirmDialog'
import { ProjectSearchBar, type ProjectSearchBarHandle } from '../components/search/ProjectSearchBar'
import { StarIcon, KeyboardIcon, EyeIcon, EyeOffIcon, ChevronIcon, LayersIcon, SortCustomIcon, SortAlphaIcon, SortBarIcon } from '../components/common/Icon'
import { pickContrastingText } from '../utils/colors'
import { CollapsePanel } from '../components/common/CollapsePanel'
import { RESOURCE_TYPE_COLORS } from '../utils/resourceTypeColors'
import { DEFAULT_TYPE_COLOR } from '../utils/colors'
import { api } from '../utils/ipc'
import { useContextMenu, type MenuItemDef } from '../components/common/ContextMenu'
import { useProjectContextMenu } from '../hooks/useProjectContextMenu'
import { matchesSearchTerm, findAllMatchedFieldKeys } from '../utils/searchUtils'
import { type SearchTerms } from '../components/search/ProjectSearchBar'
import { startDrag, endDrag } from '../utils/dragState'
import type { Resource, ResourceTypeDefinition } from '../types'

const HEADER_DBL_CLICK_MS = 300
const HEADER_RENAME_MIN_MS = 300
const HEADER_RENAME_MAX_MS = 800

function matchProjectResource(
  r: Resource,
  terms: SearchTerms,
  typeList: ResourceTypeDefinition[],
): boolean {
  for (const term of terms.phrase) {
    if (!matchesSearchTerm(r, term, typeList)) return false
  }
  for (const term of terms.tag) {
    if (!r.tags.some((t) => t.name.toLowerCase().includes(term))) return false
  }
  return true
}


function FilePlusIcon({ size = 28, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
      <path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v4" />
      <path d="M12 19h6" />
      <path d="M15 16v6" />
    </svg>
  )
}

interface Props {
  projectId: string
}

export function ProjectPage({ projectId }: Props) {
  // Narrow selectors: subscribe only to the slices this page displays so
  // live-update patches elsewhere (e.g. a watcher burst into another project)
  // don't re-render it (design §9 performance guard). Action references are
  // stable in zustand, so selecting them never triggers renders.
  const projects = useProjectStore((s) => s.projects)
  const toggleProjectFavourite = useProjectStore((s) => s.toggleProjectFavourite)
  const updateProject = useProjectStore((s) => s.updateProject)
  const projectResources = useResourceStore((s) => s.resourcesByProject[projectId])
  const fetchByProject = useResourceStore((s) => s.fetchByProject)
  const createResource = useResourceStore((s) => s.createResource)
  const deleteResource = useResourceStore((s) => s.deleteResource)
  const selectResource = useUIStore((s) => s.selectResource)
  const selectedResourceId = useUIStore((s) => s.selectedResourceId)
  const collapsedTypeGroups = useUIStore((s) => s.collapsedTypeGroups)
  const toggleTypeGroup = useUIStore((s) => s.toggleTypeGroup)
  const pendingProjectViewCmd = useUIStore((s) => s.pendingProjectViewCmd)
  const setPendingProjectViewCmd = useUIStore((s) => s.setPendingProjectViewCmd)
  const pendingDropFlashIds = useUIStore((s) => s.pendingDropFlashIds)
  const modalStack = useUIStore((s) => s.modalStack)
  const setProjectInfoPanelOpen = useUIStore((s) => s.setProjectInfoPanelOpen)
  const markResourceDeleted = useUIStore((s) => s.markResourceDeleted)
  const activeMultiSelectIds = useUIStore((s) => s.activeMultiSelectIds)
  const setActiveMultiSelectIds = useUIStore((s) => s.setActiveMultiSelectIds)
  const types = useTypeStore((s) => s.types)
  const fetchTypes = useTypeStore((s) => s.fetchTypes)
  const reorderTypes = useTypeStore((s) => s.reorderTypes)
  const { openMenu, menuNode } = useContextMenu()
  const { handleProjectContextMenu, projectMenuNode } = useProjectContextMenu()
  const [showResourceForm, setShowResourceForm] = useState(false)
  const [resourceFormInitialType, setResourceFormInitialType] = useState<string | undefined>(undefined)
  const [showProjectForm, setShowProjectForm] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [noteDropTargetId, setNoteDropTargetId] = useState<string | null>(null)

  // Windows file drag onto specific type group
  const [justDroppedIds, setJustDroppedIds] = useState<ReadonlySet<string>>(new Set())
  const [fileDragTypeTarget, setFileDragTypeTarget] = useState<string | null>(null)
  const fileDragTypeTargetRef = useRef<string | null>(null)
  fileDragTypeTargetRef.current = fileDragTypeTarget
  const fileDragTypeCounters = useRef<Record<string, number>>({})
  const savedCollapsedForFileDrag = useRef<string[] | null>(null)
  const savedCollapsedForTypeDrag = useRef<string[] | null>(null)
  const isDraggingRef = useRef(isDragging)
  isDraggingRef.current = isDragging
  const resourceListScrollRef = useRef<HTMLDivElement>(null)

  // Type group drag-and-drop reorder — SortableJS (refs declared here, effects below state)
  const typeListRef = useRef<HTMLDivElement>(null)
  const typeSortableRef = useRef<Sortable | null>(null)
  const typesDraggingRef = useRef(false)

  // Resource list drag-and-drop reorder — one SortableJS per type group
  const resourceListRefsMap = useRef<Map<string, HTMLDivElement>>(new Map())
  const resourceSortablesMap = useRef<Map<string, Sortable>>(new Map())
  // Stable per-typeId ref callbacks so React doesn't destroy/recreate SortableJS on re-renders
  const resourceCallbackRefs = useRef<Map<string, (el: HTMLDivElement | null) => void>>(new Map())

  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)
  const [confirmSingleDelete, setConfirmSingleDelete] = useState(false)
  const anchorRef = useRef<string | null>(null)
  const multiSelectedIdsRef = useRef<string[]>([])
  multiSelectedIdsRef.current = activeMultiSelectIds
  const confirmBulkDeleteRef = useRef(false)
  confirmBulkDeleteRef.current = confirmBulkDelete
  const confirmSingleDeleteRef = useRef(false)
  confirmSingleDeleteRef.current = confirmSingleDelete
  const selectedResourceIdRef = useRef(selectedResourceId)
  selectedResourceIdRef.current = selectedResourceId

  const [activeTagIds, setActiveTagIds] = useState<string[]>([])
  const [searchActive, setSearchActive] = useState(false)

  // ── Project-view type sort mode ──────────────────────────────────────────
  type ProjSortMode = 'custom' | 'alpha' | 'frequent' | 'global'
  function loadProjSortMode(pid: string): ProjSortMode {
    const raw = localStorage.getItem(`devhub_proj_sort_${pid}`)
    if (raw === 'alpha' || raw === 'frequent' || raw === 'global') return raw as ProjSortMode
    return 'custom'
  }
  function loadProjTypeOrder(pid: string): string[] | null {
    try {
      const raw = localStorage.getItem(`devhub_proj_type_order_${pid}`)
      return raw ? (JSON.parse(raw) as string[]) : null
    } catch { return null }
  }
  const [projSortMode, setProjSortMode] = useState<ProjSortMode>(() => loadProjSortMode(projectId))
  const [projTypeOrder, setProjTypeOrder] = useState<string[] | null>(() => loadProjTypeOrder(projectId))
  const projSortModeRef = useRef(projSortMode)
  projSortModeRef.current = projSortMode
  // Reset sort mode / custom order when project changes
  useEffect(() => {
    setProjSortMode(loadProjSortMode(projectId))
    setProjTypeOrder(loadProjTypeOrder(projectId))
  }, [projectId])
  const [searchTerms, setSearchTerms] = useState<SearchTerms>({ phrase: [], tag: [] })
  const [searchInitialKey, setSearchInitialKey] = useState('')
  const searchBarRef = useRef<ProjectSearchBarHandle>(null)
  const dragCounter = useRef(0)
  const noteHoverTimeout = useRef<ReturnType<typeof setTimeout>>()

  // Mutable refs so stable callbacks always see current values without stale closures
  const projectIdRef = useRef(projectId)
  projectIdRef.current = projectId
  const searchActiveRef = useRef(searchActive)
  searchActiveRef.current = searchActive
  const showResourceFormRef = useRef(showResourceForm)
  showResourceFormRef.current = showResourceForm
  const showProjectFormRef = useRef(showProjectForm)
  showProjectFormRef.current = showProjectForm
  const modalStackRef = useRef(modalStack)
  modalStackRef.current = modalStack

  // Header interaction state
  const [headerRenaming, setHeaderRenaming] = useState(false)
  const [headerRenameValue, setHeaderRenameValue] = useState('')
  const [resourceTagsVisible, setResourceTagsVisible] = useState(true)
  const headerRenameRef = useRef<HTMLInputElement>(null)
  const headerLastClickTime = useRef(0)

  const project = projects.find((p) => p.id === projectId) ?? null
  const resources = projectResources ?? []

  useEffect(() => {
    fetchByProject(projectId)
    if (types.length === 0) fetchTypes()
  }, [projectId])

  // Safety net: reset ALL drag-related state when any drag ends, to survive cancelled/failed drags
  useEffect(() => {
    function onDragEnd() {
      endDrag()
      dragCounter.current = 0
      setIsDragging(false)
      setNoteDropTargetId(null)
      document.body.classList.remove('grabbing-cursor')
    }
    document.addEventListener('dragend', onDragEnd)
    return () => {
      document.removeEventListener('dragend', onDragEnd)
      endDrag()
      document.body.classList.remove('grabbing-cursor')
    }
  }, [])

  // Restore type-group collapsed state when drag is cancelled or cursor leaves (not an actual drop —
  // drops call resetDragState synchronously which clears savedCollapsedForFileDrag first)
  useEffect(() => {
    if (isDragging) return
    if (savedCollapsedForFileDrag.current !== null) {
      useUIStore.getState().collapseAllTypeGroups(projectId, savedCollapsedForFileDrag.current)
      savedCollapsedForFileDrag.current = null
    }
    fileDragTypeCounters.current = {}
    setFileDragTypeTarget(null)
  }, [isDragging, projectId])

  // Edge auto-scroll for the resource list while dragging Windows files — mirrors Sidebar pattern
  useEffect(() => {
    const el = resourceListScrollRef.current
    if (!el) return

    let rafId: number | null = null
    let edgeDir = 0
    let edgeSpeed = 0
    const EDGE_ZONE = 120
    const MAX_SPEED = 24

    function edgeLoop() {
      if (edgeDir === 0) { rafId = null; return }
      el.scrollBy({ top: edgeDir * edgeSpeed })
      rafId = requestAnimationFrame(edgeLoop)
    }

    function setEdge(dir: number, speed: number) {
      edgeDir = dir
      edgeSpeed = speed
      if (dir !== 0 && rafId === null) rafId = requestAnimationFrame(edgeLoop)
      if (dir === 0 && rafId !== null) { cancelAnimationFrame(rafId); rafId = null }
    }

    function onDragOver(e: DragEvent) {
      if (!isDraggingRef.current) return
      const rect = el.getBoundingClientRect()
      const fromTop = e.clientY - rect.top
      const fromBottom = rect.bottom - e.clientY
      if (fromTop < EDGE_ZONE) {
        setEdge(-1, Math.round(MAX_SPEED * (1 - fromTop / EDGE_ZONE)))
      } else if (fromBottom < EDGE_ZONE) {
        setEdge(1, Math.round(MAX_SPEED * (1 - fromBottom / EDGE_ZONE)))
      } else {
        setEdge(0, 0)
      }
    }

    const onDragEnd = () => setEdge(0, 0)

    el.addEventListener('dragover', onDragOver)
    document.addEventListener('dragend', onDragEnd, true)

    return () => {
      el.removeEventListener('dragover', onDragOver)
      document.removeEventListener('dragend', onDragEnd, true)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [])

  // Edge auto-scroll for type group card drag.
  // Uses dragover (not mousemove) because native HTML5 drag suppresses mousemove events —
  // dragover fires reliably at the actual cursor position throughout the drag.
  // Top bound is measured from the bottom of the sticky sort toolbar, not the container top,
  // so the upward zone isn't eaten by the toolbar.
  useEffect(() => {
    const el = resourceListScrollRef.current
    if (!el) return

    let rafId: number | null = null
    let edgeDir = 0
    let edgeSpeed = 0
    const EDGE_ZONE = 120   // px from the effective edge where scroll activates
    const MAX_SPEED = 22    // px per frame at the very edge
    const MIN_SPEED = 4     // floor so it never barely crawls inside the zone

    function edgeLoop() {
      if (edgeDir === 0) { rafId = null; return }
      el.scrollBy({ top: edgeDir * edgeSpeed })
      rafId = requestAnimationFrame(edgeLoop)
    }

    function setEdge(dir: number, speed: number) {
      edgeDir = dir
      edgeSpeed = speed
      if (dir !== 0 && rafId === null) rafId = requestAnimationFrame(edgeLoop)
      if (dir === 0 && rafId !== null) { cancelAnimationFrame(rafId); rafId = null }
    }

    function onDragOver(e: DragEvent) {
      if (!typesDraggingRef.current) { setEdge(0, 0); return }
      const rect = el.getBoundingClientRect()
      if (e.clientX < rect.left || e.clientX > rect.right) { setEdge(0, 0); return }

      // Top edge: measured from the bottom of the sticky toolbar so the toolbar doesn't
      // shadow the upward scroll zone.
      const toolbarEl = el.querySelector('[data-sort-toolbar]') as HTMLElement | null
      const effectiveTop = toolbarEl ? toolbarEl.getBoundingClientRect().bottom : rect.top

      const fromTop    = e.clientY - effectiveTop
      const fromBottom = rect.bottom - e.clientY

      function speedForDist(dist: number): number {
        const ratio = 1 - dist / EDGE_ZONE            // 1 at edge, 0 at zone boundary
        return Math.round(MIN_SPEED + (MAX_SPEED - MIN_SPEED) * ratio)
      }

      if (fromTop < EDGE_ZONE) {
        setEdge(-1, speedForDist(Math.max(fromTop, 0)))
      } else if (fromBottom < EDGE_ZONE) {
        setEdge(1,  speedForDist(Math.max(fromBottom, 0)))
      } else {
        setEdge(0, 0)
      }
    }

    const onDragEnd = () => setEdge(0, 0)

    el.addEventListener('dragover', onDragOver)
    document.addEventListener('dragend', onDragEnd, true)

    return () => {
      el.removeEventListener('dragover', onDragOver)
      document.removeEventListener('dragend', onDragEnd, true)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [])

  useEffect(() => {
    setActiveTagIds([])
    setNoteDropTargetId(null)
    setSearchActive(false)
    setSearchTerms({ phrase: [], tag: [] })
    setSearchInitialKey('')
    setActiveMultiSelectIds([])
    anchorRef.current = null
    // When project changes, clear all stable callbacks so new ones are created with the new typeIds
    resourceCallbackRefs.current.clear()
    resourceSortablesMap.current.forEach((s) => s.destroy())
    resourceSortablesMap.current.clear()
    resourceListRefsMap.current.clear()
  }, [projectId])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (showResourceFormRef.current || showProjectFormRef.current || confirmBulkDeleteRef.current || confirmSingleDeleteRef.current) return
      if (modalStackRef.current.length > 0) return

      const target = e.target as HTMLElement
      const isInputFocused =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable

      // Escape clears multi-select first, then search
      if (e.key === 'Escape' && multiSelectedIdsRef.current.length > 0 && !isInputFocused) {
        e.preventDefault()
        setActiveMultiSelectIds([])
        anchorRef.current = null
        return
      }

      // Delete on single selected resource (not in multi-select mode)
      if (e.key === 'Delete' && multiSelectedIdsRef.current.length === 0 && selectedResourceIdRef.current && !isInputFocused) {
        e.preventDefault()
        setConfirmSingleDelete(true)
        return
      }

      // Delete key triggers bulk delete when resources are multi-selected
      if (e.key === 'Delete' && multiSelectedIdsRef.current.length > 0 && !isInputFocused) {
        e.preventDefault()
        setConfirmBulkDelete(true)
        return
      }

      // Escape closes search when no other input/editable is focused
      if (e.key === 'Escape' && searchActiveRef.current && !isInputFocused) {
        e.preventDefault()
        setSearchActive(false)
        setSearchTerms({ phrase: [], tag: [] })
        setSearchInitialKey('')
        return
      }

      // Ctrl+V: paste clipboard text into search
      if (e.ctrlKey && e.key === 'v' && !isInputFocused) {
        e.preventDefault()
        navigator.clipboard.readText().then((text) => {
          const trimmed = text.trim()
          if (!trimmed) return
          if (searchActiveRef.current) {
            searchBarRef.current?.focusAndAppend(trimmed)
          } else {
            setSearchInitialKey(trimmed)
            setSearchActive(true)
          }
        }).catch(() => { })
        return
      }

      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return

      if (searchActiveRef.current) {
        // Route keypress to search input when focus has drifted elsewhere
        if (!isInputFocused) {
          e.preventDefault()
          searchBarRef.current?.focusAndAppend(e.key)
        }
        return
      }

      if (isInputFocused) return

      // Activate search — preventDefault prevents the same keydown from
      // being inserted again once the input mounts and gains focus
      e.preventDefault()
      setSearchInitialKey(e.key)
      setSearchActive(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!pendingProjectViewCmd) return
    const { action, typeId } = pendingProjectViewCmd
    setPendingProjectViewCmd(null)
    if (action === 'create-resource') {
      setResourceFormInitialType(typeId)
      setShowResourceForm(true)
    }
  }, [pendingProjectViewCmd])

  // Navigate + select + flash after sidebar project drop
  useEffect(() => {
    if (!pendingDropFlashIds || pendingDropFlashIds.length === 0) return
    useUIStore.getState().setPendingDropFlashIds(null)
    if (pendingDropFlashIds.length > 0) selectResource(pendingDropFlashIds[0])
    // Delay the scroll+flash until the CollapsePanel 220ms animation has finished
    const newIds = new Set(pendingDropFlashIds)
    setTimeout(() => {
      setJustDroppedIds(newIds)
      setTimeout(() => setJustDroppedIds((prev) => (prev === newIds ? new Set() : prev)), 2200)
    }, 260)
  }, [pendingDropFlashIds])

  // SortableJS for type group reordering — must come after all state/ref declarations
  useEffect(() => {
    if (!typeListRef.current) return
    typeSortableRef.current?.destroy()
    typeSortableRef.current = null
    if (searchActive || projSortMode !== 'custom') return

    typeSortableRef.current = new Sortable(typeListRef.current, {
      animation: 150,
      easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
      ghostClass: 'type-group-ghost',
      dragClass: 'type-group-drag',
      handle: '.type-group-handle',
      filter: 'button, input',
      preventOnFilter: false,
      scroll: false,
      onStart: () => {
        typesDraggingRef.current = true
        document.body.classList.add('grabbing-cursor')
        // Collapse all type groups for drag — cleaner visual and avoids DOM interference.
        // Snapshot current state so we can restore it on drop.
        const pid = projectIdRef.current
        savedCollapsedForTypeDrag.current = useUIStore.getState().collapsedTypeGroups[pid] ?? []
        const allTypeIds = typeListRef.current
          ? Array.from(typeListRef.current.children)
              .map((el) => el.getAttribute('data-id'))
              .filter((id): id is string => !!id)
          : []
        useUIStore.getState().collapseAllTypeGroups(pid, allTypeIds)
      },
      onEnd: async (evt) => {
        typesDraggingRef.current = false
        document.body.classList.remove('grabbing-cursor')
        // Restore collapsed state (runs for both completed and cancelled/Escape drags).
        if (savedCollapsedForTypeDrag.current !== null) {
          useUIStore.getState().collapseAllTypeGroups(projectIdRef.current, savedCollapsedForTypeDrag.current)
          savedCollapsedForTypeDrag.current = null
        }
        if (typeListRef.current) {
          Array.from(typeListRef.current.children).forEach((child) => {
            child.classList.remove('type-group-drag', 'type-group-ghost')
          })
        }
        const { oldIndex, newIndex } = evt
        if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return
        if (!typeListRef.current) return
        const newOrder = Array.from(typeListRef.current.children)
          .map((el) => el.getAttribute('data-id'))
          .filter((id): id is string => !!id)
        // Save as project-local custom order (does not affect global type order)
        const pid = projectIdRef.current
        setProjTypeOrder(newOrder)
        localStorage.setItem(`devhub_proj_type_order_${pid}`, JSON.stringify(newOrder))
      },
    })

    return () => {
      typeSortableRef.current?.destroy()
      typeSortableRef.current = null
    }
  }, [searchActive, projectId, projSortMode])

  // Right-click during type group drag: prevent context menu and cancel via Escape
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (!typesDraggingRef.current) return
      e.preventDefault()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    }
    document.addEventListener('contextmenu', onContextMenu, true)
    return () => document.removeEventListener('contextmenu', onContextMenu, true)
  }, [])

  function makeResourceSortable(el: HTMLDivElement, typeId: string): Sortable {
    return new Sortable(el, {
      animation: 150,
      easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
      ghostClass: 'resource-ghost',
      dragClass: 'resource-drag',
      filter: 'button, input',
      preventOnFilter: false,
      onStart: (evt) => {
        document.body.classList.add('grabbing-cursor')
        const draggedId = (evt.item as HTMLElement).getAttribute('data-id') ?? ''
        if (draggedId) startDrag(draggedId, typeId)
      },
      onMove: (evt) => {
        const draggedId = (evt.dragged as HTMLElement).getAttribute('data-id') ?? ''
        const targetId = (evt.related as HTMLElement).getAttribute('data-id') ?? ''
        if (!draggedId || !targetId) return true
        const allResources = useResourceStore.getState().resourcesByProject[projectIdRef.current] ?? []
        const draggedFav = allResources.find((r) => r.id === draggedId)?.isFavourite ?? false
        const targetFav = allResources.find((r) => r.id === targetId)?.isFavourite ?? false
        return draggedFav === targetFav
      },
      onEnd: async (evt) => {
        document.body.classList.remove('grabbing-cursor')
        endDrag()
        const { oldIndex, newIndex } = evt
        if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return
        const domOrder = Array.from(el.children)
          .map((child) => child.getAttribute('data-id'))
          .filter((id): id is string => !!id)
        const resources = useResourceStore.getState().resourcesByProject[projectIdRef.current] ?? []
        const isFav = (id: string) => resources.find((r) => r.id === id)?.isFavourite ?? false
        const favIds = domOrder.filter((id) => isFav(id))
        const nonFavIds = domOrder.filter((id) => !isFav(id))
        useResourceStore.getState().reorderResources(projectIdRef.current, typeId, [...favIds, ...nonFavIds])
      },
    })
  }

  // When search toggles, create/destroy resource sortables for already-mounted elements.
  // New elements handle themselves via stable ref callbacks.
  useEffect(() => {
    if (searchActive) {
      resourceSortablesMap.current.forEach((s) => s.destroy())
      resourceSortablesMap.current.clear()
    } else {
      for (const [typeId, el] of resourceListRefsMap.current) {
        const existing = resourceSortablesMap.current.get(typeId)
        existing?.destroy()
        const sortable = makeResourceSortable(el, typeId)
        resourceSortablesMap.current.set(typeId, sortable)
      }
    }
  }, [searchActive])

  // Disable drag-and-drop while multi-select is active
  useEffect(() => {
    const disabled = activeMultiSelectIds.length > 0
    resourceSortablesMap.current.forEach((s) => s.option('disabled', disabled))
    if (typeSortableRef.current) typeSortableRef.current.option('disabled', disabled)
  }, [activeMultiSelectIds.length > 0])

  // Focus rename input when entering rename mode. Must stay ABOVE the
  // `!project` early return: with live store patching a project can appear
  // while this page is mounted, and a hook below the return would then grow
  // the hook count between renders (React #310).
  useEffect(() => {
    if (headerRenaming && headerRenameRef.current) {
      headerRenameRef.current.focus()
      headerRenameRef.current.select()
    }
  }, [headerRenaming])

  if (!project) return null

  const allProjectTags = Array.from(
    new Map(resources.flatMap((r) => r.tags).map((t) => [t.id, t])).values(),
  ).sort((a, b) => a.name.localeCompare(b.name))

  const tagFilteredResources =
    activeTagIds.length > 0
      ? resources.filter((r) => r.tags.some((t) => activeTagIds.includes(t.id)))
      : resources

  const hasSearchTerms = searchTerms.phrase.length > 0 || searchTerms.tag.length > 0
  const filteredResources =
    searchActive && hasSearchTerms
      ? tagFilteredResources.filter((r) => matchProjectResource(r, searchTerms, types))
      : tagFilteredResources

  const activeTerms = [...searchTerms.phrase, ...searchTerms.tag]

  // Phrase-term field matches drive the metadata panel flash animation on click
  const matchedFieldsMap = new Map<string, string[]>()
  if (searchActive && searchTerms.phrase.length > 0) {
    for (const r of filteredResources) {
      matchedFieldsMap.set(r.id, findAllMatchedFieldKeys(r, searchTerms.phrase, types))
    }
  }

  // All types ordered according to current sort mode (unassigned always last)
  const nonUnassigned = types.filter((t) => t.id !== 'unassigned')
  // Global order = same ordering as Resource Types page (typeStore sortOrder)
  const globalTypeOrder = [...nonUnassigned]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((t) => t.id)
  const allTypeOrder = (() => {
    if (projSortMode === 'global') {
      return [...globalTypeOrder, 'unassigned']
    }
    if (projSortMode === 'alpha') {
      return [
        ...nonUnassigned.sort((a, b) => a.name.localeCompare(b.name)).map((t) => t.id),
        'unassigned',
      ]
    }
    if (projSortMode === 'frequent') {
      const countMap: Record<string, number> = {}
      for (const r of filteredResources) { countMap[r.type] = (countMap[r.type] ?? 0) + 1 }
      return [
        ...nonUnassigned
          .sort((a, b) => (countMap[b.id] ?? 0) - (countMap[a.id] ?? 0) || a.name.localeCompare(b.name))
          .map((t) => t.id),
        'unassigned',
      ]
    }
    // 'custom' — use project-local drag order if set, else fall back to global sortOrder
    if (projTypeOrder && projTypeOrder.length > 0) {
      const orderSet = new Set(projTypeOrder)
      const ordered = projTypeOrder.filter((id) => globalTypeOrder.includes(id))
      const newTypes = globalTypeOrder.filter((id) => !orderSet.has(id))
      return [...ordered, ...newTypes, 'unassigned']
    }
    return [...globalTypeOrder, 'unassigned']
  })()

  const grouped = allTypeOrder.map((typeId) => {
    const items = filteredResources.filter((r) => r.type === typeId)
    // Favourites always on top within each type group
    const favs = items.filter((r) => r.isFavourite)
    const rest = items.filter((r) => !r.isFavourite)
    return { typeId, items: [...favs, ...rest] }
  }).filter((g) => g.items.length > 0)

  const reorderableGroups = grouped.filter((g) => g.typeId !== 'unassigned')
  const unassignedGroup = grouped.find((g) => g.typeId === 'unassigned')

  const effectiveCollapsed = searchActive ? [] : (collapsedTypeGroups[projectId] ?? [])

  function handleSearchDismiss() {
    setSearchActive(false)
    setSearchTerms({ phrase: [], tag: [] })
    setSearchInitialKey('')
  }

  function toggleTag(tagId: string) {
    setActiveTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    )
  }

  // ─── Project-level drag handlers ───────────────────────────────────────────

  function handleDragEnter(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    dragCounter.current++
    if (dragCounter.current === 1) {
      // Snapshot current collapsed state then collapse all non-linked_files types
      savedCollapsedForFileDrag.current = useUIStore.getState().collapsedTypeGroups[projectId] ?? []
      const toCollapse = types
        .filter((t) => !t.fields.some((f) => f.type === 'linked_files'))
        .map((t) => t.id)
      useUIStore.getState().collapseAllTypeGroups(projectId, toCollapse)
    }
    setIsDragging(true)
  }

  function handleDragLeave() {
    dragCounter.current--
    if (dragCounter.current <= 0) {
      dragCounter.current = 0
      setIsDragging(false)
      setNoteDropTargetId(null)
    }
  }

  function resetDragState(keepTypeExpanded?: string) {
    // Restore synchronously so the type card is open before the resource card re-renders
    if (savedCollapsedForFileDrag.current !== null) {
      const toRestore = keepTypeExpanded
        ? savedCollapsedForFileDrag.current.filter((t) => t !== keepTypeExpanded)
        : savedCollapsedForFileDrag.current
      useUIStore.getState().collapseAllTypeGroups(projectId, toRestore)
      savedCollapsedForFileDrag.current = null
    }
    fileDragTypeCounters.current = {}
    setFileDragTypeTarget(null)
    dragCounter.current = 0
    setIsDragging(false)
    setNoteDropTargetId(null)
  }

  // ─── Per-type file drag handlers (enter/leave on each type group card) ──────

  function handleTypeFileDragEnter(e: React.DragEvent, typeId: string) {
    if (!e.dataTransfer.types.includes('Files')) return
    fileDragTypeCounters.current[typeId] = (fileDragTypeCounters.current[typeId] ?? 0) + 1
    setFileDragTypeTarget(typeId)
  }

  function handleTypeFileDragLeave(typeId: string) {
    fileDragTypeCounters.current[typeId] = Math.max((fileDragTypeCounters.current[typeId] ?? 1) - 1, 0)
    if (fileDragTypeCounters.current[typeId] === 0) {
      setFileDragTypeTarget((prev) => (prev === typeId ? null : prev))
    }
  }

  function handleDragOver(e: React.DragEvent) {
    if (e.dataTransfer.types.includes('Files')) e.preventDefault()
  }

  async function handleDrop(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    const targetTypeId = fileDragTypeTargetRef.current ?? 'unassigned'
    // Restore collapse synchronously: keep target type expanded so it's open before the card mounts
    resetDragState(targetTypeId)

    const files = Array.from(e.dataTransfer.files)
    // Run API call and CollapsePanel animation (220ms) in parallel — scroll only after card is fully visible
    const [created] = await Promise.all([
      Promise.all(
        files.map((file) => {
          const base = file.name
          const ext = base.includes('.') ? base.slice(base.lastIndexOf('.')) : ''
          const name = ext ? base.slice(0, base.lastIndexOf('.')) : base
          return createResource({ projectId, type: targetTypeId, name, addedViaWatcher: targetTypeId === 'unassigned', filePath: api.getPathForFile(file) })
        }),
      ),
      new Promise<void>((r) => setTimeout(r, 260)),
    ])
    // Select first resource then flash — scroll happens after type card is fully open
    if (created.length > 0) selectResource(created[0].id)
    const newIds = new Set(created.map((r) => r.id))
    setJustDroppedIds(newIds)
    setTimeout(() => setJustDroppedIds((prev) => (prev === newIds ? new Set() : prev)), 2200)
  }

  // ─── Note card hover callbacks (debounced to prevent flicker between cards) ─

  function handleNoteHoverStart(id: string) {
    clearTimeout(noteHoverTimeout.current)
    setNoteDropTargetId(id)
  }

  function handleNoteHoverEnd(id: string) {
    clearTimeout(noteHoverTimeout.current)
    noteHoverTimeout.current = setTimeout(() => {
      setNoteDropTargetId((prev) => (prev === id ? null : prev))
    }, 50)
  }

  // ─── Stable per-typeId ref callback factory ───────────────────────────────
  // Returns the same function reference for a given typeId on every render.
  // React skips ref calls when the function reference is unchanged, so SortableJS
  // is never disrupted by parent re-renders.
  function getResourceListRef(typeId: string): (el: HTMLDivElement | null) => void {
    let cb = resourceCallbackRefs.current.get(typeId)
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        if (el) {
          resourceListRefsMap.current.set(typeId, el)
          if (!searchActiveRef.current) {
            const existing = resourceSortablesMap.current.get(typeId)
            existing?.destroy()
            const sortable = makeResourceSortable(el, typeId)
            resourceSortablesMap.current.set(typeId, sortable)
          }
        } else {
          resourceListRefsMap.current.delete(typeId)
          const existing = resourceSortablesMap.current.get(typeId)
          existing?.destroy()
          resourceSortablesMap.current.delete(typeId)
        }
      }
      resourceCallbackRefs.current.set(typeId, cb)
    }
    return cb
  }

  // Flat ordered list of all visible resource IDs (across all type groups, in display order)
  const flatResourceIds = grouped.flatMap((g) => g.items.map((r) => r.id))

  function handleMultiSelectToggle(id: string, shiftKey: boolean, _typeId: string) {
    const isSingleSelectOnly = activeMultiSelectIds.length === 0 && !!selectedResourceId

    if (shiftKey) {
      let anchorId = anchorRef.current

      // Seed single-selected resource as anchor on first shift+click
      if (!anchorId && isSingleSelectOnly) {
        anchorId = selectedResourceId!
        anchorRef.current = selectedResourceId
      }

      if (!anchorId) {
        anchorRef.current = id
        setActiveMultiSelectIds([id])
        if (isSingleSelectOnly) selectResource(null)
        return
      }

      // Range select across the flat list; replaces current selection
      const anchorIdx = flatResourceIds.indexOf(anchorId)
      const curIdx = flatResourceIds.indexOf(id)
      const newIds = anchorIdx !== -1 && curIdx !== -1
        ? flatResourceIds.slice(Math.min(anchorIdx, curIdx), Math.max(anchorIdx, curIdx) + 1)
        : [id]

      setActiveMultiSelectIds(newIds)
      if (isSingleSelectOnly) selectResource(null)
      // Anchor does NOT change on shift+click

    } else {
      // Ctrl+click: anchor updates to the clicked item
      anchorRef.current = id
      const base = isSingleSelectOnly ? [selectedResourceId!] : [...activeMultiSelectIds]
      const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id]
      setActiveMultiSelectIds(next)
      if (isSingleSelectOnly) selectResource(null)
    }
  }

  async function handleSingleDelete() {
    if (!selectedResourceId) return
    await deleteResource(selectedResourceId)
    markResourceDeleted(selectedResourceId)
    selectResource(null)
    setConfirmSingleDelete(false)
  }

  async function handleBulkDelete() {
    const ids = activeMultiSelectIds
    await Promise.all(ids.map((id) => deleteResource(id)))
    ids.forEach((id) => markResourceDeleted(id))
    if (ids.includes(selectedResourceId ?? '')) selectResource(null)
    setActiveMultiSelectIds([])
    setConfirmBulkDelete(false)
  }

  function renderResourceList(typeId: string, items: typeof filteredResources, typeColor: string) {
    return (
      <div ref={getResourceListRef(typeId)} style={{ display: 'flex', flexDirection: 'column', gap: '2px', paddingTop: '2px' }}>
        {items.map((r) => {
          const fields = matchedFieldsMap.get(r.id)
          return (
            <div key={r.id} data-id={r.id} style={{ display: 'flex' }}>
              <div style={{ width: '10px', flexShrink: 0, marginLeft: '10px', borderRight: `3px solid ${typeColor}52` }} />
              <div style={{ flex: 1 }}>
                <ResourceCard
                  resource={r}
                  project={project}
                  onTagClick={toggleTag}
                  activeTagIds={activeTagIds}
                  activeTerms={activeTerms}
                  flashMatchedFields={fields?.length ? fields : undefined}
                  isProjectDragging={isDragging}
                  isNoteDropTarget={noteDropTargetId === r.id}
                  isDimmed={isDragging && !!noteDropTargetId && noteDropTargetId !== r.id}
                  hideTags={!resourceTagsVisible}
                  onNoteHoverStart={() => handleNoteHoverStart(r.id)}
                  onNoteHoverEnd={() => handleNoteHoverEnd(r.id)}
                  onNoteDropHandled={() => resetDragState(r.type)}
                  isMultiSelected={activeMultiSelectIds.includes(r.id)}
                  isAnyMultiSelected={activeMultiSelectIds.length > 0}
                  onMultiSelectToggle={(id, shiftKey) => handleMultiSelectToggle(id, shiftKey, typeId)}
                  onClearMultiSelect={() => { setActiveMultiSelectIds([]); anchorRef.current = null }}
                  isJustDropped={justDroppedIds.has(r.id)}
                  softenBorder
                />
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  const projectColor = project.color

  function handleHeaderClick() {
    const now = Date.now()
    const delta = now - headerLastClickTime.current
    headerLastClickTime.current = now

    if (delta >= HEADER_RENAME_MIN_MS && delta <= HEADER_RENAME_MAX_MS) {
      // Slow double-click → inline rename
      setHeaderRenameValue(project.name)
      setHeaderRenaming(true)
    } else {
      // Single click → toggle info panel; if resource was selected, always show panel
      const ui = useUIStore.getState()
      const panelVisible = ui.projectInfoPanelOpen && ui.selectedResourceId === null
      selectResource(null)
      setProjectInfoPanelOpen(!panelVisible)
    }
  }

  async function confirmHeaderRename() {
    setHeaderRenaming(false)
    const trimmed = headerRenameValue.trim()
    if (trimmed && trimmed !== project.name) {
      await updateProject(projectId, { name: trimmed })
    }
  }

  function cancelHeaderRename() {
    setHeaderRenaming(false)
  }

  return (
    <div
      className="flex flex-col h-full overflow-hidden relative"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {menuNode}
      {projectMenuNode}
      {/* Project header */}
      <div
        className="flex-shrink-0 border-b border-gray-700 cursor-pointer select-none"
        style={{
          borderTop: `3px solid ${projectColor}`,
          backgroundColor: selectedResourceId === null ? 'var(--bg-project-hdr)' : 'var(--bg-project-sel)',
          transition: 'background-color 150ms ease',
        }}
        onClick={handleHeaderClick}
        onContextMenu={(e) => {
          if (activeMultiSelectIds.length > 0) return
          handleProjectContextMenu(e, projectId)
        }}
        title="Click to open/close info panel · Slow double-click to rename · Right-click for menu"
      >
        {/* Name row */}
        <div
          className="grid items-center gap-2.5 px-5 pt-3 pb-1"
          style={{ gridTemplateColumns: '1fr auto 1fr' }}
        >
          <div className={`flex items-center gap-2.5 min-w-0 transition-opacity duration-150 ${searchActive ? 'opacity-40' : ''}`}>
            <span className="w-4 h-4 rounded-full flex-shrink-0" style={{ backgroundColor: projectColor }} />

            {headerRenaming ? (
              <input
                ref={headerRenameRef}
                value={headerRenameValue}
                onChange={(e) => setHeaderRenameValue(e.target.value)}
                onBlur={confirmHeaderRename}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') { e.preventDefault(); headerRenameRef.current?.blur() }
                  if (e.key === 'Escape') cancelHeaderRename()
                }}
                onClick={(e) => e.stopPropagation()}
                className="flex-1 min-w-0 bg-gray-900 border border-blue-500 px-2 py-0.5 text-base font-bold text-gray-100 focus:outline-none"
              />
            ) : (
              <h1 className="text-base font-bold text-gray-100 leading-tight tracking-tight flex-1 truncate">{project.name}</h1>
            )}
          </div>

          <div
            className="flex justify-center cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            {searchActive ? (
              <div style={{ width: '384px', maxWidth: '100%' }}>
                <ProjectSearchBar
                  ref={searchBarRef}
                  initialValue={searchInitialKey}
                  resourceTags={allProjectTags}
                  onTermsChange={(terms) => setSearchTerms(terms)}
                  onDismiss={handleSearchDismiss}
                />
              </div>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 px-2 py-1 text-xs text-gray-400"
                title="Press any letter to start searching"
              >
                <KeyboardIcon size={12} />
                <span>type to search</span>
              </span>
            )}
          </div>

          <div className={`flex items-center justify-end gap-2.5 transition-opacity duration-150 ${searchActive ? 'opacity-40' : ''}`}>
            <button
              onClick={(e) => { e.stopPropagation(); toggleProjectFavourite(projectId) }}
              title={project.isFavourite ? 'Remove from favourites' : 'Add to favourites'}
              className="flex-shrink-0 leading-none hover:opacity-80 transition-none p-0.5"
              style={{ color: project.isFavourite ? 'var(--clr-accent-star)' : 'var(--clr-text-dim)' }}
            >
              <StarIcon size={15} filled={project.isFavourite} />
            </button>

            <button
              onClick={(e) => { e.stopPropagation(); setShowResourceForm(true) }}
              className="text-xs px-2 py-1 flex-shrink-0 hover:brightness-110 transition-all"
              style={{ backgroundColor: projectColor, color: pickContrastingText(projectColor) }}
            >
              + Add resource
            </button>
          </div>
        </div>

        {/* Meta row: description + group + labels */}
        <div className="flex items-start gap-2 px-5 pb-2.5" style={{ paddingLeft: '46px' }}>
          <div className="flex flex-col items-start gap-0.5 flex-1 min-w-0">
            {project.description && (
              <p className="text-xs text-gray-400 truncate w-full">{project.description}</p>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); setResourceTagsVisible((v) => !v) }}
              title={resourceTagsVisible ? 'Hide tags on resource cards' : 'Show tags on resource cards'}
              className="flex items-center gap-1 text-micro text-gray-500 hover:text-gray-200 transition-none mt-1.5 px-1.5 py-0.5"
              style={{ border: '1px solid color-mix(in srgb, var(--clr-border-faint) 35%, transparent)', borderRadius: 'var(--border-radius-sm)' }}
            >
              {resourceTagsVisible ? <EyeIcon size={11} /> : <EyeOffIcon size={11} />}
              tags
            </button>
          </div>
          <div className="flex flex-col items-end gap-1 flex-shrink-0">
            {project.groupName && (
              <span
                className="text-micro px-1.5 py-px border"
                style={{ color: projectColor, backgroundColor: `${projectColor}20`, borderColor: `${projectColor}50` }}
              >
                {project.groupName}
              </span>
            )}
            {(project.projectTags ?? []).length > 0 && (
              <div className="flex flex-wrap gap-1 justify-end">
                {(project.projectTags ?? []).slice(0, 5).map((t) => (
                  <span
                    key={t}
                    className="text-micro px-1.5 py-px"
                    style={{
                      color: projectColor,
                      backgroundColor: `${projectColor}1A`,
                      border: `1px solid ${projectColor}55`,
                      borderRadius: 'var(--border-radius-sm)',
                    }}
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Resource list */}
      <div
        ref={resourceListScrollRef}
        className="flex-1 overflow-y-auto [scrollbar-gutter:stable]"
        style={activeMultiSelectIds.length > 0 ? { userSelect: 'none' } : undefined}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            selectResource(null)
            setActiveMultiSelectIds([])
            anchorRef.current = null
          }
        }}
        onContextMenu={(e) => {
          if (activeMultiSelectIds.length > 0) return
          const typeIds = grouped.map((g) => g.typeId)
          const ui = useUIStore.getState()
          openMenu(e, [
            {
              kind: 'action',
              label: 'Create new resource',
              onClick: () => ui.setPendingProjectViewCmd({ action: 'create-resource' }),
            },
            { kind: 'separator' },
            {
              kind: 'action',
              label: 'Expand all',
              onClick: () => ui.expandAllTypeGroups(projectId),
            },
            {
              kind: 'action',
              label: 'Collapse all',
              onClick: () => ui.collapseAllTypeGroups(projectId, typeIds),
            },
          ])
        }}
      >
        {resources.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
            <p className="text-sm text-gray-500">No resources yet.</p>
            <button
              onClick={() => setShowResourceForm(true)}
              className="text-sm text-blue-400 hover:text-blue-300"
            >
              + Add your first resource
            </button>
          </div>
        ) : grouped.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-center">
            <p className="text-sm text-gray-500">
              {searchActive ? 'No resources match your search.' : 'No resources match the active filters.'}
            </p>
            {searchActive ? (
              <button
                onClick={handleSearchDismiss}
                className="text-xs text-gray-500 hover:text-gray-300 underline"
              >
                Clear search
              </button>
            ) : (
              <button
                onClick={() => setActiveTagIds([])}
                className="text-xs text-gray-500 hover:text-gray-300 underline"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className={activeMultiSelectIds.length >= 2 ? 'pb-16' : 'pb-4'} style={{ paddingTop: '0' }}>
            {/* Sort + expand/collapse toolbar — sticky so it stays visible while scrolling */}
            {(() => {
              const typeIds = reorderableGroups.map((g) => g.typeId)
              const allCollapsed = typeIds.length > 0 && typeIds.every((id) => effectiveCollapsed.includes(id))
              return (
                <div
                  data-sort-toolbar
                  className="flex items-center gap-1 px-3 py-2"
                  style={{
                    position: 'sticky',
                    top: 0,
                    zIndex: 4,
                    flexWrap: 'nowrap',
                    minWidth: 0,
                    backgroundColor: 'var(--clr-bg-base)',
                    borderBottom: '1px solid var(--clr-border-faint)',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    title={allCollapsed ? 'Expand all' : 'Collapse all'}
                    onClick={(e) => {
                      e.stopPropagation()
                      const ui = useUIStore.getState()
                      if (allCollapsed) ui.expandAllTypeGroups(projectId)
                      else ui.collapseAllTypeGroups(projectId, typeIds)
                    }}
                    className="inline-flex items-center justify-center w-6 h-6 text-gray-500 hover:text-gray-300 hover:bg-gray-700/60 transition-none"
                    style={{ borderRadius: 'var(--border-radius-sm)' }}
                  >
                    <ChevronIcon
                      direction={allCollapsed ? 'right' : 'down'}
                      size={10}
                      color="currentColor"
                      transition={false}
                    />
                  </button>

              <div className="flex-1" />

              {/* Sort mode — icon-only buttons */}
              {([
                { mode: 'global'   as ProjSortMode, title: 'Same order as Resource Types page',icon: <LayersIcon     size={12} /> },
                { mode: 'custom'   as ProjSortMode, title: 'Custom order (drag to reorder)',   icon: <SortCustomIcon size={11} /> },
                { mode: 'alpha'    as ProjSortMode, title: 'Sort alphabetically',              icon: <SortAlphaIcon  size={12} /> },
                { mode: 'frequent' as ProjSortMode, title: 'Most used (most resources first)', icon: <SortBarIcon    size={11} /> },
              ]).map(({ mode, title, icon }) => {
                const active = projSortMode === mode
                return (
                  <button
                    key={mode}
                    type="button"
                    title={title}
                    onClick={() => { setProjSortMode(mode); localStorage.setItem(`devhub_proj_sort_${projectId}`, mode) }}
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
              )
            })()}

            {/* SortableJS container — reorderable type groups only */}
            <div ref={typeListRef} style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              {reorderableGroups.map(({ typeId, items }) => {
                const typeDef = types.find((t) => t.id === typeId)
                const typeColor = typeDef?.color ?? RESOURCE_TYPE_COLORS[typeId] ?? DEFAULT_TYPE_COLOR
                const groupLabel = typeDef?.name ?? typeId
                const isCollapsed = effectiveCollapsed.includes(typeId)
                const isFileDragTarget = isDragging && fileDragTypeTarget === typeId
                return (
                  <div
                    key={typeId}
                    data-id={typeId}
                    onDragEnter={(e) => handleTypeFileDragEnter(e, typeId)}
                    onDragLeave={() => handleTypeFileDragLeave(typeId)}
                    style={isFileDragTarget ? {
                      outline: `2px solid ${typeColor}`,
                      outlineOffset: '-2px',
                      backgroundColor: `${typeColor}12`,
                      transition: 'outline-color 120ms ease, background-color 120ms ease',
                    } : undefined}
                  >
                    {/* Entire header is the drag handle — buttons are filtered out by SortableJS */}
                    <div
                      role="button"
                      tabIndex={0}
                      className="type-group-handle w-full flex items-center gap-2.5 text-left"
                      style={{
                        '--type-color': typeColor,
                        borderBottom: `3px solid ${typeColor}`,
                        background: `${typeColor}14`,
                        padding: '9px 12px',
                        cursor: 'pointer',
                      } as React.CSSProperties}
                      onClick={() => !isDragging && toggleTypeGroup(projectId, typeId)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!isDragging) toggleTypeGroup(projectId, typeId) } }}
                      onContextMenu={(e) => {
                        e.stopPropagation()
                        if (activeMultiSelectIds.length > 0) return
                        const typeName = typeDef?.name ?? typeId
                        const typeGroupItems: MenuItemDef[] = [
                          {
                            kind: 'action',
                            label: `Create ${typeName}`,
                            onClick: () => useUIStore.getState().setPendingProjectViewCmd({
                              action: 'create-resource',
                              typeId,
                            }),
                          },
                          ...(typeId !== 'unassigned' ? [
                            { kind: 'separator' as const },
                            {
                              kind: 'action' as const,
                              label: 'Edit type',
                              onClick: () => useUIStore.getState().setEditingType(typeId, projectId),
                            },
                          ] : []),
                        ]
                        openMenu(e, typeGroupItems)
                      }}
                    >
                      <ChevronIcon size={10} direction={isCollapsed ? 'right' : 'down'} color={typeColor} />
                      <span style={{ color: typeColor, fontSize: '13px', fontWeight: 600 }}>
                        {groupLabel}
                      </span>
                      <span
                        className="text-micro px-1.5 py-0.5 ml-auto flex-shrink-0"
                        style={{ color: typeColor, backgroundColor: `${typeColor}20` }}
                      >
                        {isFileDragTarget ? '↓ drop' : items.length}
                      </span>
                    </div>

                    <CollapsePanel open={!isCollapsed}>
                      {renderResourceList(typeId, items, typeColor)}
                    </CollapsePanel>
                  </div>
                )
              })}
            </div>

            {/* Unassigned group — always last, outside SortableJS scope */}
            {unassignedGroup && (() => {
              const { typeId, items } = unassignedGroup
              const typeDef = types.find((t) => t.id === typeId)
              const typeColor = typeDef?.color ?? RESOURCE_TYPE_COLORS[typeId] ?? DEFAULT_TYPE_COLOR
              const isCollapsed = effectiveCollapsed.includes(typeId)
              const isFileDragTarget = isDragging && fileDragTypeTarget === typeId
              return (
                <div
                  style={{
                    marginTop: reorderableGroups.length > 0 ? '24px' : undefined,
                    ...(isFileDragTarget ? {
                      outline: `2px solid ${typeColor}`,
                      outlineOffset: '-2px',
                      backgroundColor: `${typeColor}12`,
                      transition: 'outline-color 120ms ease, background-color 120ms ease',
                    } : {}),
                  }}
                  onDragEnter={(e) => handleTypeFileDragEnter(e, typeId)}
                  onDragLeave={() => handleTypeFileDragLeave(typeId)}
                >
                  <button
                    className="w-full flex items-center gap-2.5 text-left"
                    style={{
                      borderBottom: `3px dashed ${typeColor}`,
                      background: `${typeColor}0E`,
                      padding: '9px 12px',
                      opacity: 0.85,
                      borderRadius: 0,
                      cursor: 'pointer',
                    }}
                    onClick={() => !isDragging && toggleTypeGroup(projectId, typeId)}
                    onContextMenu={(e) => {
                      e.stopPropagation()
                      if (activeMultiSelectIds.length > 0) return
                      openMenu(e, [
                        {
                          kind: 'action',
                          label: 'Edit (assign type)',
                          onClick: () => useUIStore.getState().setPendingProjectViewCmd({
                            action: 'create-resource',
                            typeId,
                          }),
                        },
                      ])
                    }}
                  >
                    <ChevronIcon size={10} direction={isCollapsed ? 'right' : 'down'} color={typeColor} />
                    <span style={{ color: typeColor, fontSize: '13px', fontWeight: 600 }}>
                      Unassigned
                    </span>
                    <span
                      className="text-micro px-1.5 py-0.5 ml-auto flex-shrink-0"
                      style={{ color: typeColor, backgroundColor: `${typeColor}20` }}
                    >
                      {isFileDragTarget ? '↓ drop' : items.length}
                    </span>
                  </button>

                  <CollapsePanel open={!isCollapsed}>
                    {renderResourceList(typeId, items, typeColor)}
                  </CollapsePanel>
                </div>
              )
            })()}
          </div>
        )}
      </div>

      {/* Bulk action bar */}
      {activeMultiSelectIds.length >= 2 && (
        <div
          className="absolute bottom-0 left-0 right-0 z-30 flex items-center gap-3 px-4 py-2.5 border-t border-gray-700"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
        >
          <span className="text-sm text-gray-400">{activeMultiSelectIds.length} resources selected</span>
          <button
            onClick={() => setConfirmBulkDelete(true)}
            className="text-xs btn-danger px-2.5 py-1 ml-auto"
          >
            Delete selected
          </button>
          <button
            onClick={() => setActiveMultiSelectIds([])}
            className="text-xs text-gray-500 hover:text-gray-300 px-2 py-1 border border-gray-600 hover:border-gray-500"
          >
            Clear
          </button>
        </div>
      )}

      {confirmBulkDelete && (
        <ConfirmDialog
          title={`Delete ${activeMultiSelectIds.length} resources`}
          message={`Delete ${activeMultiSelectIds.length} resources? This cannot be undone.`}
          confirmLabel={`Delete ${activeMultiSelectIds.length} resources`}
          onConfirm={handleBulkDelete}
          onCancel={() => setConfirmBulkDelete(false)}
        />
      )}

      {confirmSingleDelete && (() => {
        const res = resources.find((r) => r.id === selectedResourceId)
        if (!res) return null
        return (
          <ConfirmDialog
            title="Delete resource"
            message={`Delete "${res.name}"? This cannot be undone.`}
            confirmLabel="Delete"
            onConfirm={handleSingleDelete}
            onCancel={() => setConfirmSingleDelete(false)}
          />
        )
      })()}

      {/* ── Drag overlay: state 1 — general drop zone (fades when a specific type or card is targeted) ── */}
      {isDragging && (
        <div
          className="absolute inset-0 pointer-events-none z-40 flex flex-col items-center justify-center gap-3"
          style={{
            backgroundColor: `${projectColor}0F`,
            border: `2px solid ${projectColor}`,
            opacity: (noteDropTargetId || fileDragTypeTarget) ? 0 : 1,
            transition: 'opacity 150ms ease',
          }}
        >
          <FilePlusIcon size={32} color={projectColor} />
          <p className="text-sm font-semibold" style={{ color: projectColor }}>
            Drop files to add to {project.name}
          </p>
        </div>
      )}

      {showResourceForm && (
        <ResourceForm
          projectId={projectId}
          initialType={resourceFormInitialType}
          onClose={() => { setShowResourceForm(false); setResourceFormInitialType(undefined) }}
          onSaved={() => {
            setShowResourceForm(false)
            setResourceFormInitialType(undefined)
          }}
        />
      )}

      {showProjectForm && (
        <ProjectForm
          project={project}
          onClose={() => setShowProjectForm(false)}
          onSaved={() => setShowProjectForm(false)}
        />
      )}

    </div>
  )
}
