import React, { useMemo, useState, useEffect, useRef } from 'react'
import Sortable from 'sortablejs'
import { useProjectStore } from '../../store/projectStore'
import { useResourceStore } from '../../store/resourceStore'
import { useGroupStore } from '../../store/groupStore'
import { useLabelTagStore } from '../../store/labelTagStore'
import { useUIStore } from '../../store/uiStore'
import { ConfirmDialog } from '../common/ConfirmDialog'
import { ChevronIcon } from '../common/Icon'
import { CountBadge } from '../common/CountBadge'
import { CollapsePanel } from '../common/CollapsePanel'
import { ProjectTagInput } from '../common/ProjectTagInput'
import { DeleteGroupConfirm } from '../common/GroupModals'
import { api } from '../../utils/ipc'
import { useContextMenu } from '../common/ContextMenu'
import { dispatchAction } from '../../utils/contextMenuBus'
import type { Project, GroupRecord } from '../../types'
import { DEFAULT_PROJECT_COLOR } from '../../types/colors'

const LS_COLLAPSED_KEY = 'sidebar_group_collapsed'
const DEFAULT_COLOR = DEFAULT_PROJECT_COLOR
const DBL_CLICK_MS = 300
const RENAME_MIN_DELAY_MS = 300
const RENAME_MAX_DELAY_MS = 800

function loadCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(LS_COLLAPSED_KEY) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

function saveCollapsed(state: Record<string, boolean>): void {
  localStorage.setItem(LS_COLLAPSED_KEY, JSON.stringify(state))
}

interface Props {
  projects: Project[]
  search: string
  activeProjectId: string | null
  onProjectClick: (projectId: string) => void
  onProjectDoubleClick?: (projectId: string) => void
  renameRequestedProjectId?: string | null
  onRenameConsumed?: () => void
  searchActive?: boolean
  onFileDrop?: () => void
  onGroupTagClick?: (tag: string) => void
}

interface Group {
  key: string
  id: string | null
  name: string
  projects: Project[]
  isPending?: boolean
}

interface PendingGroup {
  key: string
  name: string
}

export function GroupView({
  projects,
  search,
  activeProjectId,
  onProjectClick,
  onProjectDoubleClick,
  renameRequestedProjectId,
  onRenameConsumed,
  searchActive,
  onFileDrop,
  onGroupTagClick,
}: Props) {
  const { createProject, updateProject, deleteProject } = useProjectStore()
  const { createResource } = useResourceStore()
  const { setEditingProject, setActivePage, activePage, pendingGroupViewCmd, setPendingGroupViewCmd, setActiveGroupId } = useUIStore()
  const { openMenu, menuNode } = useContextMenu()

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(loadCollapsed)

  // Groups and group-tag names come from shared live stores — mutations
  // anywhere (incl. the sidebar or the other window) propagate via data events
  const dbGroups = useGroupStore((s) => s.groups)
  const groupTagEntries = useLabelTagStore((s) => s.groupTags)
  const allGroupTagNames = useMemo(() => groupTagEntries.map((t) => t.name), [groupTagEntries])

  // Pending groups (UI-only, not yet backed by a project in DB)
  const [pendingGroups, setPendingGroups] = useState<PendingGroup[]>([])

  // Group inline rename
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [isNewGroup, setIsNewGroup] = useState(false)
  const renameInputRef = useRef<HTMLInputElement>(null)

  // Project inline rename
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const [renameProjectValue, setRenameProjectValue] = useState('')
  const [isNewProject, setIsNewProject] = useState(false)
  const renameProjectInputRef = useRef<HTMLInputElement>(null)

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
  const [editGroupName, setEditGroupName] = useState('')
  const [editGroupTags, setEditGroupTags] = useState<string[]>([])

  // Group header double-click tracking
  const groupLastClickTime = useRef<Record<string, number>>({})

  // Project drag state (for group highlight visual feedback)
  const [dragProjectId, setDragProjectId] = useState<string | null>(null)
  const [dragOverGroupKey, setDragOverGroupKey] = useState<string | null>(null)
  const dragCounters = useRef<Record<string, number>>({})
  const isDraggingProjectRef = useRef(false)
  const dragOverGroupKeyRef = useRef<string | null>(null)
  const preDragProjectCollapsedRef = useRef<Record<string, boolean>>({})
  const collapsedRef = useRef<Record<string, boolean>>({})

  // File drag state (files dragged from Windows)
  const [fileAnyDragActive, setFileAnyDragActive] = useState(false)
  const [fileDragTargetId, setFileDragTargetId] = useState<string | null>(null)
  const fileDragCounters = useRef<Record<string, number>>({})
  const fileDragPreCollapsedRef = useRef<Record<string, boolean>>({})
  const groupViewContainerRef = useRef<HTMLDivElement>(null)

  // Group list SortableJS
  const groupListRef = useRef<HTMLDivElement>(null)
  const groupSortableRef = useRef<Sortable | null>(null)
  const groupsDraggingRef = useRef(false)
  const preDragCollapsedRef = useRef<Record<string, boolean>>({})

  // Project list SortableJS (one per group)
  const projectListRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const projectSortablesMap = useRef<Map<string, Sortable>>(new Map())

  // Click timing for double-click and slow-click detection
  const projectLastClickTime = useRef<Record<string, number>>({})

  useEffect(() => { collapsedRef.current = collapsed }, [collapsed])

  useEffect(() => {
    if (editingKey && renameInputRef.current) {
      renameInputRef.current.focus()
      renameInputRef.current.select()
      renameInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [editingKey])

  useEffect(() => {
    if (editingProjectId && renameProjectInputRef.current) {
      renameProjectInputRef.current.focus()
      renameProjectInputRef.current.select()
      renameProjectInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [editingProjectId])

  // React to external rename request (e.g. F2 key from Sidebar in group view)
  useEffect(() => {
    if (!renameRequestedProjectId) return
    const project = projects.find((p) => p.id === renameRequestedProjectId)
    if (!project) return
    setEditingProjectId(renameRequestedProjectId)
    setRenameProjectValue(project.name)
    setIsNewProject(false)
    onRenameConsumed?.()
  }, [renameRequestedProjectId])

  const activeProjectIdRef = useRef(activeProjectId)
  activeProjectIdRef.current = activeProjectId
  const projectsRef = useRef(projects)
  projectsRef.current = projects

  // F2 key: rename active project in group view
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'F2') return
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
      if (!activeProjectIdRef.current) return
      const project = projectsRef.current.find((p) => p.id === activeProjectIdRef.current)
      if (!project) return
      setEditingProjectId(activeProjectIdRef.current)
      setRenameProjectValue(project.name)
      setIsNewProject(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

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
        if (id) handleRenameGroupOption(id, groupName ?? '')
        break
      case 'edit-group':
        if (id) handleEditGroupOption(id, groupName ?? '')
        break
      case 'delete-group': {
        if (!id) break
        const group = groups.find((g) => g.key === id)
        handleDeleteGroupRequest(id, groupName ?? '', group?.projects ?? [], group?.id ?? null)
        break
      }
      case 'rename-project': {
        if (!id) break
        const project = projects.find((p) => p.id === id)
        if (project) {
          setEditingProjectId(project.id)
          setRenameProjectValue(project.name)
          setIsNewProject(false)
        }
        break
      }
    }
  }, [pendingGroupViewCmd])

  const lowerSearch = search.toLowerCase()

  const filteredProjects = useMemo(() => {
    let result = projects.filter((p) => !p.archived)
    if (lowerSearch) {
      result = result.filter((p) =>
        p.name.toLowerCase().includes(lowerSearch) ||
        p.projectTags.some((t) => t.toLowerCase().includes(lowerSearch)),
      )
    }
    return result
  }, [projects, lowerSearch])

  const groups = useMemo((): Group[] => {
    // Start from dbGroups as the authoritative list — preserves empty groups and DB sort_order
    const named: Record<string, Project[]> = {}
    for (const g of dbGroups) {
      named[g.name] = []
    }

    // Also include any group names found on non-archived projects not yet in dbGroups
    for (const p of projects) {
      if (!p.archived && p.groupName && !(p.groupName in named)) {
        named[p.groupName] = []
      }
    }

    // Assign search-filtered projects to their groups
    const ungrouped: Project[] = []
    for (const p of filteredProjects) {
      if (p.groupName && p.groupName in named) {
        named[p.groupName].push(p)
      } else if (!p.groupName) {
        ungrouped.push(p)
      }
    }

    // Sort projects within each group alphabetically
    for (const name of Object.keys(named)) {
      named[name].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    }

    // Build result in dbGroups order (sort_order from DB)
    const result: Group[] = dbGroups.map((dbGroup) => ({
      key: dbGroup.name,
      id: dbGroup.id,
      name: dbGroup.name,
      projects: named[dbGroup.name] ?? [],
    }))

    // Include groups from projects not yet in dbGroups (brief window after update)
    for (const name of Object.keys(named)) {
      if (!dbGroups.some((g) => g.name === name)) {
        result.push({ key: name, id: null, name, projects: named[name] })
      }
    }

    // Pending groups not yet persisted to DB
    for (const pg of pendingGroups) {
      if (!result.some((r) => r.name === pg.name)) {
        result.push({ key: pg.key, id: null, name: pg.name, projects: [], isPending: true })
      }
    }

    // Ungrouped section last
    if (ungrouped.length > 0) {
      ungrouped.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      result.push({ key: '__ungrouped__', id: null, name: '', projects: ungrouped })
    }

    return result
  }, [dbGroups, projects, filteredProjects, pendingGroups])

  // ─── Group list SortableJS ─────────────────────────────────────────────────
  const namedGroups = groups.filter((g) => g.key !== '__ungrouped__')
  const ungroupedSection = groups.find((g) => g.key === '__ungrouped__')

  useEffect(() => {
    if (!groupListRef.current) return
    groupSortableRef.current?.destroy()
    groupSortableRef.current = null
    if (lowerSearch) return  // disable when searching

    groupSortableRef.current = new Sortable(groupListRef.current, {
      animation: 150,
      easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
      ghostClass: 'group-list-ghost',
      dragClass: 'group-list-drag',
      handle: '.group-drag-handle',
      onStart: () => {
        groupsDraggingRef.current = true
        document.body.classList.add('grabbing-cursor')
        preDragCollapsedRef.current = { ...collapsed }
        groupListRef.current?.classList.add('group-list-dragging')
      },
      onEnd: async (evt) => {
        groupsDraggingRef.current = false
        document.body.classList.remove('grabbing-cursor')
        groupListRef.current?.classList.remove('group-list-dragging')

        const { oldIndex, newIndex } = evt
        const shouldReorder =
          oldIndex !== undefined && newIndex !== undefined &&
          oldIndex !== newIndex && !!groupListRef.current

        if (shouldReorder && groupListRef.current) {
          const newOrder = Array.from(groupListRef.current.children)
            .map((el) => el.getAttribute('data-id'))
            .filter((id): id is string => !!id)
          // Optimistic update so the collapsed-state re-render shows the new order already
          setDbGroups((prev) => {
            const idToIdx = new Map(newOrder.map((id, i) => [id, i]))
            return [...prev].sort((a, b) => (idToIdx.get(a.id) ?? 999) - (idToIdx.get(b.id) ?? 999))
          })
          // Restore pre-drag collapsed state (batched with setDbGroups, one re-render)
          setCollapsed((prev) => {
            const restored = { ...prev, ...preDragCollapsedRef.current }
            saveCollapsed(restored)
            return restored
          })
          await api.reorderGroups(newOrder)
        } else {
          setCollapsed((prev) => {
            const restored = { ...prev, ...preDragCollapsedRef.current }
            saveCollapsed(restored)
            return restored
          })
        }
      },
    })

    return () => {
      groupSortableRef.current?.destroy()
      groupSortableRef.current = null
    }
  }, [lowerSearch])

  // ─── Project list SortableJS (cross-group drag) ────────────────────────────
  useEffect(() => {
    projectSortablesMap.current.forEach((s) => s.destroy())
    projectSortablesMap.current.clear()

    const allGroups = [...namedGroups, ...(ungroupedSection ? [ungroupedSection] : [])]

    for (const group of allGroups) {
      const el = projectListRefs.current.get(group.key)
      if (!el) continue

      const sortable = new Sortable(el, {
        group: { name: 'sidebar-projects', pull: true, put: ['sidebar-projects'] },
        sort: false,
        animation: 150,
        ghostClass: 'sidebar-project-ghost',
        dragClass: 'sidebar-project-drag',
        filter: 'input',
        preventOnFilter: true,
        onStart: (evt) => {
          isDraggingProjectRef.current = true
          document.body.classList.add('grabbing-cursor')
          const projectId = evt.item.getAttribute('data-id')
          if (projectId) setDragProjectId(projectId)
          dragCounters.current = {}
          dragOverGroupKeyRef.current = null
          // Collapse all groups so only headers are visible as drop targets
          preDragProjectCollapsedRef.current = { ...collapsedRef.current }
          const allCollapsed: Record<string, boolean> = {}
          for (const g of allGroups) allCollapsed[g.key] = true
          setCollapsed(allCollapsed)
        },
        onEnd: async (evt) => {
          isDraggingProjectRef.current = false
          document.body.classList.remove('grabbing-cursor')
          setDragProjectId(null)
          const targetGroupKey = dragOverGroupKeyRef.current
          setDragOverGroupKey(null)
          dragOverGroupKeyRef.current = null
          dragCounters.current = {}

          // Restore pre-drag collapsed state
          const restored = preDragProjectCollapsedRef.current
          setCollapsed(restored)
          saveCollapsed(restored)

          // Revert any DOM movement SortableJS made
          if (evt.from !== evt.to) {
            const oldIdx = evt.oldIndex ?? 0
            const fromChildren = Array.from(evt.from.children)
            evt.from.insertBefore(evt.item, fromChildren[oldIdx] ?? null)
          }

          const projectId = evt.item.getAttribute('data-id')
          if (!projectId) return

          const project = projects.find((p) => p.id === projectId)
          if (!project) return

          // Target is determined by which group header was hovered, not by SortableJS's evt.to
          if (!targetGroupKey) return

          let finalGroupName: string
          if (targetGroupKey === '__ungrouped__') {
            finalGroupName = ''
          } else {
            const targetGroup = allGroups.find((g) => g.key === targetGroupKey)
            if (!targetGroup) return
            finalGroupName = targetGroup.name
          }

          if (project.groupName === finalGroupName) return

          useProjectStore.getState().patchProject({ ...project, groupName: finalGroupName })
          await updateProject(projectId, { groupName: finalGroupName })

          if (targetGroupKey.startsWith('__pending__')) {
            setPendingGroups((prev) => prev.filter((pg) => pg.key !== targetGroupKey))
          }
        },
      })

      projectSortablesMap.current.set(group.key, sortable)
    }

    return () => {
      projectSortablesMap.current.forEach((s) => s.destroy())
      projectSortablesMap.current.clear()
    }
  }, [groups])

  // Safety net: reset project-drag state if drag ends outside any valid drop target
  useEffect(() => {
    function onDragEnd() {
      if (!isDraggingProjectRef.current) return
      isDraggingProjectRef.current = false
      document.body.classList.remove('grabbing-cursor')
      setDragProjectId(null)
      setDragOverGroupKey(null)
      dragOverGroupKeyRef.current = null
      dragCounters.current = {}
      const restored = preDragProjectCollapsedRef.current
      setCollapsed((prev) => {
        const next = { ...prev, ...restored }
        saveCollapsed(next)
        return next
      })
    }
    document.addEventListener('dragend', onDragEnd)
    return () => document.removeEventListener('dragend', onDragEnd)
  }, [])

  // ─── Collapse ─────────────────────────────────────────────────────────────

  function toggleCollapsed(key: string) {
    setCollapsed((prev) => {
      // Default undefined (unvisited group) to true (collapsed) before toggling
      const next = { ...prev, [key]: !(prev[key] ?? true) }
      saveCollapsed(next)
      return next
    })
  }

  function isGroupCollapsed(key: string): boolean {
    if (lowerSearch || searchActive) return false
    return collapsed[key] ?? true
  }

  // ─── Name generators ──────────────────────────────────────────────────────

  function generateUniqueGroupName(): string {
    const existing = new Set([
      ...groups.map((g) => g.name),
      ...pendingGroups.map((pg) => pg.name),
    ])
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

  // ─── Context menu ─────────────────────────────────────────────────────────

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
      { kind: 'action', label: 'Rename', onClick: () => handleRenameGroupOption(group.key, group.name) },
      { kind: 'action', label: 'Edit group', onClick: () => handleEditGroupOption(group.key, group.name) },
      { kind: 'separator' },
      { kind: 'action', label: 'Delete group', danger: true, onClick: () => handleDeleteGroupRequest(group.key, group.name, group.projects, group.id) },
    ])
  }

  function handleProjectContextMenu(e: React.MouseEvent, projectId: string) {
    e.preventDefault()
    e.stopPropagation()
    const project = projects.find((p) => p.id === projectId)
    if (!project) return
    openMenu(e, [
      { kind: 'action', label: 'Rename', onClick: () => { setEditingProjectId(projectId); setRenameProjectValue(project.name); setIsNewProject(false) } },
      { kind: 'separator' },
      { kind: 'action', label: project.isFavourite ? 'Remove from favourites' : 'Add to favourites', onClick: async () => {
        // The project-updated data event patches the store
        await api.toggleProjectFavourite(projectId)
      }},
      { kind: 'separator' },
      { kind: 'action', label: 'Edit project', onClick: () => setEditingProject(projectId) },
      { kind: 'separator' },
      { kind: 'action', label: 'Delete project', danger: true, onClick: () => dispatchAction('confirmDeleteProject', projectId, { name: project.name }) },
    ])
  }

  // ─── Group hover detection for highlight during project drag ──────────────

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

  // ─── File drag handlers (files from OS) ──────────────────────────────────

  function handleContainerFileDragEnter(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    if (fileAnyDragActive) return
    // Expand all groups so every project is reachable as a drop target
    fileDragPreCollapsedRef.current = { ...collapsedRef.current }
    const allExpanded: Record<string, boolean> = {}
    for (const g of groups) allExpanded[g.key] = false
    setCollapsed(allExpanded)
    setFileAnyDragActive(true)
  }

  function handleContainerFileDragLeave(e: React.DragEvent) {
    if (!fileAnyDragActive) return
    const container = groupViewContainerRef.current
    const related = e.relatedTarget as Node | null
    if (container && related && container.contains(related)) return
    resetFileDragState()
  }

  function handleContainerFileDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  function resetFileDragState(keepOpenGroupKey?: string) {
    fileDragCounters.current = {}
    setFileAnyDragActive(false)
    setFileDragTargetId(null)
    const restored = keepOpenGroupKey
      ? { ...fileDragPreCollapsedRef.current, [keepOpenGroupKey]: false }
      : { ...fileDragPreCollapsedRef.current }
    setCollapsed(restored)
    saveCollapsed(restored)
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
    const project = projects.find((p) => p.id === projectId)
    const groupKey = project ? (project.groupName || '__ungrouped__') : undefined
    resetFileDragState(groupKey)
    onFileDrop?.()
    const files = Array.from(e.dataTransfer.files)
    await Promise.all(
      files.map((file) => {
        const base = file.name
        const ext = base.includes('.') ? base.slice(base.lastIndexOf('.')) : ''
        const name = ext ? base.slice(0, base.lastIndexOf('.')) : base
        return createResource({ projectId, type: 'unassigned', name, addedViaWatcher: true })
      }),
    )
  }

  // ─── Group inline rename ──────────────────────────────────────────────────

  async function confirmRename() {
    if (!editingKey) return
    const trimmed = renameValue.trim()
    const key = editingKey
    const isNew = isNewGroup
    const currentGroup = groups.find((g) => g.key === key)

    setEditingKey(null)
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

  function cancelRename() {
    if (!editingKey) return
    const key = editingKey
    const isNew = isNewGroup
    setEditingKey(null)
    setIsNewGroup(false)
    if (isNew && key.startsWith('__pending__')) {
      setPendingGroups((prev) => prev.filter((pg) => pg.key !== key))
    }
  }

  // ─── Project inline rename ─────────────────────────────────────────────────

  async function confirmProjectRename() {
    if (!editingProjectId) return
    const trimmed = renameProjectValue.trim()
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

  // ─── Project click (single / double / slow) ───────────────────────────────

  function handleProjectClick(projectId: string) {
    const now = Date.now()
    const last = projectLastClickTime.current[projectId] ?? 0
    const delta = now - last
    projectLastClickTime.current[projectId] = now

    const wasActive = projectId === activeProjectId

    onProjectClick(projectId)

    if (delta > 0 && delta < DBL_CLICK_MS) {
      // Double-click → switch to project view with focus mode
      onProjectDoubleClick?.(projectId)
    } else if (delta >= RENAME_MIN_DELAY_MS && delta <= RENAME_MAX_DELAY_MS && wasActive) {
      // Slow-double-click window → inline rename
      const project = projects.find((p) => p.id === projectId)
      if (project) {
        setEditingProjectId(projectId)
        setRenameProjectValue(project.name)
        setIsNewProject(false)
      }
    }
  }

  // ─── Context menu actions ─────────────────────────────────────────────────

  async function handleNewProject(groupName: string) {
    // Expand the target section before creating so the new row is visible for inline rename
    const targetKey = groupName || '__ungrouped__'
    setCollapsed((prev) => {
      const next = { ...prev, [targetKey]: false }
      saveCollapsed(next)
      return next
    })
    const name = generateUniqueProjectName()
    const created = await createProject({ name, description: '', color: DEFAULT_COLOR, groupName, projectTags: [] })
    if (groupName) {
      setPendingGroups((prev) => prev.filter((pg) => pg.name !== groupName))
    }
    setEditingProjectId(created.id)
    setRenameProjectValue(name)
    setIsNewProject(true)
  }

  function handleNewGroup() {
    const name = generateUniqueGroupName()
    const key = `__pending__${Date.now()}`
    setPendingGroups((prev) => [...prev, { key, name }])
    setCollapsed((prev) => ({ ...prev, [key]: false }))
    setEditingKey(key)
    setRenameValue(name)
    setIsNewGroup(true)
  }

  function handleExpandAll() {
    const next: Record<string, boolean> = {}
    setCollapsed(next)
    saveCollapsed(next)
  }

  function handleCollapseAll() {
    const next: Record<string, boolean> = {}
    for (const g of groups) {
      next[g.key] = true
    }
    setCollapsed(next)
    saveCollapsed(next)
  }

  function handleRenameGroupOption(groupKey: string, groupName: string) {
    setEditingKey(groupKey)
    setRenameValue(groupName)
    setIsNewGroup(false)
  }

  function handleEditGroupOption(groupKey: string, groupName: string) {
    const group = dbGroups.find((g) => g.name === groupName)
    if (!group) return
    setEditGroupTarget({ key: groupKey, id: group.id, name: groupName, tags: group.tags })
    setEditGroupName(groupName)
    setEditGroupTags(group.tags)
  }

  async function saveEditGroup() {
    if (!editGroupTarget) return
    const trimmedName = editGroupName.trim()
    if (!trimmedName) return
    if (trimmedName !== editGroupTarget.name) {
      await api.renameGroup(editGroupTarget.id, trimmedName)
    }
    await api.setGroupTags(editGroupTarget.id, editGroupTags)
    setEditGroupTarget(null)
  }

  function cancelEditGroup() {
    setEditGroupTarget(null)
  }

  function handleGroupHeaderClick(key: string, group: Group) {
    const now = Date.now()
    const last = groupLastClickTime.current[key] ?? 0
    groupLastClickTime.current[key] = now
    const delta = now - last

    if (delta > 0 && delta < DBL_CLICK_MS && group.id) {
      // Double-click: open group home screen, collapse all others, expand this group
      setCollapsed((prev) => {
        const next: Record<string, boolean> = { ...prev }
        for (const g of groups) next[g.key] = true
        next[key] = false
        saveCollapsed(next)
        return next
      })
      setActiveGroupId(group.id)
      setActivePage('home')
      return
    }

    // Single click: toggle collapsed as before
    if (group.projects.length > 0) {
      toggleCollapsed(key)
    }
  }

  function handleDeleteGroupRequest(groupKey: string, groupName: string, groupProjects: Project[], groupId: string | null) {
    setDeleteGroupTarget({ key: groupKey, id: groupId, name: groupName, projectIds: groupProjects.map((p) => p.id) })
  }

  async function executeDeleteGroup(deleteProjects: boolean) {
    if (!deleteGroupTarget) return
    if (deleteGroupTarget.id) {
      await api.deleteGroup(deleteGroupTarget.id, deleteProjects)
    } else {
      setPendingGroups((prev) => prev.filter((pg) => pg.key !== deleteGroupTarget.key))
    }
    setDeleteGroupTarget(null)
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  const isDragging = dragProjectId !== null
  const draggedProject = isDragging ? projects.find((p) => p.id === dragProjectId) : null

  function renderGroupItem(group: Group) {
    const isCollapsed = isGroupCollapsed(group.key)
    const label = group.name || 'Ungrouped'
    const isDropTarget = dragOverGroupKey === group.key
    const alreadyInGroup = draggedProject
      ? (group.key === '__ungrouped__'
          ? draggedProject.groupName === ''
          : draggedProject.groupName === group.name)
      : false
    // Always highlight the project's current group while dragging
    const isCurrentGroup = isDragging && alreadyInGroup && !isDropTarget

    let headerStyle: React.CSSProperties
    if (isDropTarget) {
      headerStyle = { border: '3px solid var(--color-drop)', backgroundColor: 'color-mix(in srgb, var(--color-drop) 10%, transparent)' }
    } else if (isCurrentGroup) {
      headerStyle = { border: '3px solid var(--color-attention)', backgroundColor: 'color-mix(in srgb, var(--color-attention) 10%, transparent)' }
    } else {
      headerStyle = { border: '3px solid transparent' }
    }

    return (
      <div
        key={group.key}
        onDragEnter={(e) => handleGroupDragEnter(e, group.key)}
        onDragLeave={(e) => handleGroupDragLeave(e, group.key)}
        onDragOver={(e) => { if (isDraggingProjectRef.current) e.preventDefault() }}
      >
        {/* Group header */}
        {editingKey === group.key ? (
          <div
            className="flex items-center gap-1.5 px-3 py-[5px]"
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
          >
            <ChevronIcon size={10} direction="down" transition={false} />
            <input
              ref={renameInputRef}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') confirmRename()
                if (e.key === 'Escape') cancelRename()
              }}
              onBlur={confirmRename}
              className="flex-1 bg-gray-900 border border-blue-500 px-1 py-0 text-xs text-gray-100 focus:outline-none"
            />
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              if (group.key !== '__ungrouped__') {
                handleGroupHeaderClick(group.key, group)
              } else if (group.projects.length > 0) {
                toggleCollapsed(group.key)
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                if (group.key !== '__ungrouped__') {
                  handleGroupHeaderClick(group.key, group)
                } else if (group.projects.length > 0) {
                  toggleCollapsed(group.key)
                }
              }
            }}
            onContextMenu={(e) => handleGroupHeaderContextMenu(e, group)}
            className={`group-drag-handle w-full flex items-center gap-1.5 px-3 py-[5px] text-left cursor-pointer select-none ${group.projects.length > 0 && !fileAnyDragActive ? 'hover:bg-[var(--clr-hover-bg-subtle)]' : ''}`}
            style={{ ...headerStyle, opacity: fileAnyDragActive ? 0.7 : 1, pointerEvents: fileAnyDragActive ? 'none' : undefined }}
          >
            {group.projects.length > 0 ? (
              <ChevronIcon size={10} direction={isCollapsed ? 'right' : 'down'} />
            ) : (
              <span className="flex-shrink-0" style={{ width: '9px', display: 'inline-block' }} />
            )}
            <span className="text-micro font-semibold text-gray-400 uppercase tracking-wider truncate" style={{ maxWidth: '60%' }}>
              {label}
            </span>
            {/* Group tags pills (named groups only, not when dragging) */}
            {group.key !== '__ungrouped__' && !isDropTarget && !isCurrentGroup && !isDragging && (() => {
              const dbGroup = dbGroups.find((g) => g.name === group.name)
              const tags = dbGroup?.tags ?? []
              if (tags.length === 0) return null
              const visible = tags.slice(0, 2)
              const extra = tags.length - visible.length
              return (
                <div className="flex items-center gap-0.5 flex-shrink-0 ml-1 overflow-hidden">
                  {visible.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        onGroupTagClick?.(t)
                      }}
                      className="text-micro px-1 py-px text-blue-300 bg-blue-900/40 border border-blue-700/50 hover:bg-blue-800/50 flex-shrink-0"
                      style={{ borderRadius: 'var(--border-radius-sm)' }}
                    >
                      {t}
                    </button>
                  ))}
                  {extra > 0 && (
                    <span className="text-micro text-gray-500 flex-shrink-0">+{extra}</span>
                  )}
                </div>
              )
            })()}
            <span className="flex-1" />
            {isDropTarget ? (
              <span className="text-micro text-blue-400 flex-shrink-0 font-medium">
                {alreadyInGroup
                  ? 'Already in this group'
                  : group.key === '__ungrouped__'
                    ? 'Drop to ungroup'
                    : `Drop to assign to ${label}`}
              </span>
            ) : isCurrentGroup ? (
              <span className="text-micro text-amber-400 flex-shrink-0 font-medium">current</span>
            ) : group.projects.length > 0 ? (
              <CountBadge count={group.projects.length} />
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
            {group.projects.map((p) => {
              const isActive = p.id === activeProjectId
              const isBeingDragged = p.id === dragProjectId

              if (editingProjectId === p.id) {
                return (
                  <div
                    key={p.id}
                    data-id={p.id}
                    className="flex items-center gap-2 pl-7 pr-3 py-[5px] border-l-2 border-blue-400"
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
                  >
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                    <input
                      ref={renameProjectInputRef}
                      value={renameProjectValue}
                      onChange={(e) => setRenameProjectValue(e.target.value)}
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

              const isFileTarget = fileDragTargetId === p.id
              return (
                <button
                  key={p.id}
                  data-id={p.id}
                  type="button"
                  onClick={() => !fileAnyDragActive && handleProjectClick(p.id)}
                  onContextMenu={(e) => handleProjectContextMenu(e, p.id)}
                  onDragEnter={(e) => handleProjectFileDragEnter(e, p.id)}
                  onDragLeave={() => handleProjectFileDragLeave(p.id)}
                  onDragOver={handleProjectFileDragOver}
                  onDrop={(e) => handleProjectFileDrop(e, p.id)}
                  className={`w-full flex items-center gap-2 pl-7 pr-3 py-[5px] text-left transition-none cursor-pointer ${
                    fileAnyDragActive
                      ? ''
                      : isActive
                        ? 'border-l-2 border-transparent bg-[var(--clr-selected-bg)] text-gray-100'
                        : 'border-l-2 border-transparent text-gray-300 hover:bg-[var(--clr-hover-bg)]'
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
                >
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                  <span className="text-sm truncate flex-1" style={{ color: fileAnyDragActive ? 'var(--clr-text-secondary)' : undefined }}>{p.name}</span>
                  {fileAnyDragActive && (
                    <span
                      className="text-micro flex-shrink-0 font-medium"
                      style={{ color: isFileTarget ? p.color : 'var(--color-star-off)' }}
                    >
                      {isFileTarget ? '↓ drop' : '+ files'}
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

  return (
    <>
      {menuNode}
      {/* Edit group modal */}
      {editGroupTarget && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-[200]"
          onClick={cancelEditGroup}
        >
          <div
            className="bg-gray-800 border border-gray-700 p-4 max-w-[300px] w-full mx-4"
            style={{ borderRadius: 'var(--border-radius-lg)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm font-medium text-gray-200 mb-3">Edit group</p>
            <div className="flex flex-col gap-3">
              <div>
                <label className="block text-xs text-gray-400 mb-1">Name</label>
                <input
                  autoFocus
                  value={editGroupName}
                  onChange={(e) => setEditGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') saveEditGroup()
                    if (e.key === 'Escape') cancelEditGroup()
                  }}
                  className="w-full bg-gray-900 border border-gray-600 focus:border-blue-400 px-2 py-1.5 text-sm text-gray-100 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Tags</label>
                <ProjectTagInput
                  value={editGroupTags}
                  onChange={setEditGroupTags}
                  allTags={allGroupTagNames}
                />
              </div>
            </div>
            <div className="flex gap-2 justify-end mt-4">
              <button
                type="button"
                onClick={cancelEditGroup}
                className="px-3 py-1.5 text-xs text-gray-400 hover:text-gray-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveEditGroup}
                className="px-3 py-1.5 text-xs btn-primary"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete group confirm dialog */}
      {deleteGroupTarget && (
        <DeleteGroupConfirm
          groupName={deleteGroupTarget.name}
          projectCount={deleteGroupTarget.projectIds.length}
          onConfirm={executeDeleteGroup}
          onCancel={() => setDeleteGroupTarget(null)}
        />
      )}

      {/* Main container */}
      <div
        ref={groupViewContainerRef}
        className="flex flex-col min-h-full"
        onContextMenu={handleContainerContextMenu}
        onDragEnter={handleContainerFileDragEnter}
        onDragLeave={handleContainerFileDragLeave}
        onDragOver={handleContainerFileDragOver}
        onDrop={(e) => {
          if (!fileAnyDragActive) return
          e.preventDefault()
          resetFileDragState()
          onFileDrop?.()
        }}
      >
        {/* SortableJS container for named groups */}
        <div ref={groupListRef}>
          {namedGroups.map((group) => {
            // Only groups with a DB id get data-id for SortableJS reorder
            const attrs = group.id ? { 'data-id': group.id } : {}
            return (
              <div key={group.key} {...attrs}>
                {renderGroupItem(group)}
              </div>
            )
          })}
        </div>

        {/* Ungrouped section — always last, not part of SortableJS */}
        {ungroupedSection && renderGroupItem(ungroupedSection)}

        {groups.length === 0 && (
          <p className="text-micro text-gray-300 italic px-3 py-2">No projects match</p>
        )}
      </div>
    </>
  )
}
