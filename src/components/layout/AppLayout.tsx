import React, { useEffect, useRef, useState } from 'react'
import { Sidebar } from './Sidebar'
import { MainPanel } from './MainPanel'
import { MetadataPanel } from './MetadataPanel'
import { ProjectInfoPanel } from './ProjectInfoPanel'
import { MultiSelectTagPanel } from './MultiSelectTagPanel'
import { Titlebar } from './Titlebar'
import { GlobalEditModals } from '../GlobalEditModals'
import { ConfirmDialog } from '../common/ConfirmDialog'
import { AppNotificationStack } from '../common/AppNotificationStack'
import { WatcherToastStack } from '../watcher/WatcherToastStack'
import { useUIStore } from '../../store/uiStore'
import { useSettingsStore } from '../../store/settingsStore'
import { useResourceStore } from '../../store/resourceStore'
import { useProjectStore } from '../../store/projectStore'
import { useTypeStore } from '../../store/typeStore'
import { api } from '../../utils/ipc'
import { onAction } from '../../utils/contextMenuBus'
import { copyWithNotification, copyPathsWithNotification } from '../../utils/clipboard'

const LS_SIDEBAR_WIDTH = 'devhub_sidebar_width'
const LS_METADATA_WIDTH = 'devhub_metadata_width'
const LS_SIDEBAR_COLLAPSED = 'devhub_sidebar_collapsed'
const SIDEBAR_MIN = 160
const SIDEBAR_MAX = 320
const SIDEBAR_DEFAULT = 200
const METADATA_MIN = 240
const METADATA_MAX = 480
const METADATA_DEFAULT = 280

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function loadStoredWidth(key: string, defaultVal: number): number {
  const stored = localStorage.getItem(key)
  if (!stored) return defaultVal
  const parsed = parseInt(stored, 10)
  return isNaN(parsed) ? defaultVal : parsed
}

function PanelDragHandle({ onMouseDown }: { onMouseDown: (e: React.MouseEvent) => void }) {
  const [hovered, setHovered] = useState(false)
  return (
    <div
      onMouseDown={onMouseDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: 4,
        flexShrink: 0,
        cursor: 'col-resize',
        position: 'relative',
        zIndex: 10,
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: '50%',
          transform: 'translateX(-50%)',
          width: 1,
          backgroundColor: hovered ? 'var(--clr-text-dim)' : 'var(--clr-border)',
          transition: 'background-color 0.15s ease',
        }}
      />
    </div>
  )
}

interface ConfirmPayload {
  id: string
  type: 'resource' | 'project'
  name: string
}

export function AppLayout() {
  const selectedResourceId = useUIStore((s) => s.selectedResourceId)
  const activePage = useUIStore((s) => s.activePage)
  const projectInfoPanelOpen = useUIStore((s) => s.projectInfoPanelOpen)
  const activeMultiSelectIds = useUIStore((s) => s.activeMultiSelectIds)

  const activeProjectId =
    typeof activePage === 'object' && activePage.type === 'project'
      ? activePage.projectId
      : null
  const showProjectInfo = activeProjectId !== null && selectedResourceId === null && projectInfoPanelOpen
  const showMultiSelectPanel = activeMultiSelectIds.length > 0 && selectedResourceId === null && !showProjectInfo
  const showRightPanel = selectedResourceId !== null || showProjectInfo || showMultiSelectPanel

  const [sidebarWidth, setSidebarWidth] = useState(() =>
    loadStoredWidth(LS_SIDEBAR_WIDTH, SIDEBAR_DEFAULT),
  )
  const [metadataWidth, setMetadataWidth] = useState(() =>
    loadStoredWidth(LS_METADATA_WIDTH, METADATA_DEFAULT),
  )
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    localStorage.getItem(LS_SIDEBAR_COLLAPSED) === 'true',
  )

  function toggleSidebarCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev
      localStorage.setItem(LS_SIDEBAR_COLLAPSED, String(next))
      return next
    })
  }
  const resizingRef = useRef<{
    type: 'sidebar' | 'metadata'
    startX: number
    startWidth: number
    liveWidth: number
  } | null>(null)
  const sidebarContainerRef = useRef<HTMLDivElement>(null)
  const metadataContainerRef = useRef<HTMLDivElement>(null)

  const [confirmPayload, setConfirmPayload] = useState<ConfirmPayload | null>(null)

  useEffect(() => {
    function handleMouseMove(e: MouseEvent) {
      if (!resizingRef.current) return
      const { type, startX, startWidth } = resizingRef.current
      const delta = e.clientX - startX
      if (type === 'sidebar') {
        const w = clamp(startWidth + delta, SIDEBAR_MIN, SIDEBAR_MAX)
        resizingRef.current.liveWidth = w
        if (sidebarContainerRef.current) sidebarContainerRef.current.style.width = `${w}px`
      } else {
        const w = clamp(startWidth - delta, METADATA_MIN, METADATA_MAX)
        resizingRef.current.liveWidth = w
        if (metadataContainerRef.current) metadataContainerRef.current.style.width = `${w}px`
      }
    }
    function handleMouseUp() {
      if (!resizingRef.current) return
      const { type, liveWidth } = resizingRef.current
      // Re-enable transition before committing so collapse/expand still animates.
      if (sidebarContainerRef.current) sidebarContainerRef.current.style.transition = ''
      if (metadataContainerRef.current) metadataContainerRef.current.style.transition = ''
      if (type === 'sidebar') {
        setSidebarWidth(liveWidth)
        localStorage.setItem(LS_SIDEBAR_WIDTH, String(liveWidth))
      } else {
        setMetadataWidth(liveWidth)
        localStorage.setItem(LS_METADATA_WIDTH, String(liveWidth))
      }
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      resizingRef.current = null
    }
    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  function startResize(e: React.MouseEvent, type: 'sidebar' | 'metadata', startWidth: number) {
    e.preventDefault()
    resizingRef.current = { type, startX: e.clientX, startWidth, liveWidth: startWidth }
    // Kill the CSS transition for instant DOM response during drag.
    // Restored in handleMouseUp so collapse/expand still animates.
    if (type === 'sidebar' && sidebarContainerRef.current) sidebarContainerRef.current.style.transition = 'none'
    if (type === 'metadata' && metadataContainerRef.current) metadataContainerRef.current.style.transition = 'none'
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  // Clear any stuck modal stack entries when navigating between pages
  useEffect(() => {
    useUIStore.getState().clearAllModals()
  }, [activePage])

  useEffect(() => {
    return window.electronAPI.onNavigateTo((target) => {
      const ui = useUIStore.getState()
      if (target.kind === 'resource') {
        ui.setActivePage({ type: 'project', projectId: target.projectId })
        ui.selectResource(target.resourceId)
        ui.setProjectInfoPanelOpen(true)
        setTimeout(() => {
          ui.setAnimationTarget({ resourceId: target.resourceId, matchedFields: [], trigger: Date.now(), fromSearch: true })
        }, 120)
      } else if (target.kind === 'project') {
        ui.setActivePage({ type: 'project', projectId: target.projectId })
        ui.setPendingGroupViewCmd({ action: 'reveal-for-project', id: target.projectId })
      } else if (target.kind === 'group') {
        ui.setActiveGroupId(target.groupId)
        ui.setActivePage('home')
        ui.setPendingGroupViewCmd({ action: 'reveal-for-group', id: target.groupId })
      } else if (target.kind === 'tag-category') {
        ui.setActivePage('allTags')
      }
    })
  }, [])

  useEffect(() => {
    return window.electronAPI.onShellPaths(({ items }) => {
      useUIStore.getState().setPendingShellPaths(items)
    })
  }, [])

  // When a Case-B navigation needs the sidebar open, expand it
  const shellShouldExpandSidebar = useUIStore((s) => s.shellShouldExpandSidebar)
  useEffect(() => {
    if (!shellShouldExpandSidebar) return
    setSidebarCollapsed(false)
    localStorage.setItem(LS_SIDEBAR_COLLAPSED, 'false')
    useUIStore.getState().clearShellShouldExpandSidebar()
  }, [shellShouldExpandSidebar])

  useEffect(() => {
    function handleAction({ action, id, extra }: { action: string; id: string; extra?: Record<string, string> }) {
      const ui = useUIStore.getState()
      const resources = useResourceStore.getState()
      const projects = useProjectStore.getState()

      switch (action) {
        case 'open':
          ui.selectResource(id)
          break
        case 'edit':
          ui.setEditingResource(id)
          break
        case 'resourceUpdated': {
          api.getResourceById(id).then((updated) => {
            if (updated) resources.patchResource(updated)
          })
          break
        }
        case 'deleted':
          resources.removeFromStore(id)
          ui.markResourceDeleted(id)
          if (ui.selectedResourceId === id) ui.selectResource(null)
          break
        case 'editProject':
          ui.setEditingProject(id)
          break
        case 'projectDeleted':
          projects.removeFromStore(id)
          if (typeof ui.activePage === 'object' && ui.activePage.projectId === id) {
            ui.setActivePage('home')
          }
          break
        case 'confirmDelete':
          setConfirmPayload({ id, type: 'resource', name: extra?.name ?? '' })
          break
        case 'confirmDeleteProject':
          setConfirmPayload({ id, type: 'project', name: extra?.name ?? '' })
          break
        case 'type-group:edit-type':
          ui.setEditingType(id)
          break
        case 'project-view:expand-all':
          ui.expandAllTypeGroups(id)
          break
        case 'project-view:collapse-all':
          ui.collapseAllTypeGroups(id, JSON.parse(extra?.typeIds ?? '[]'))
          break
        case 'project-view:create-resource':
        case 'type-group:create':
          ui.setPendingProjectViewCmd({ action: 'create-resource', typeId: extra?.typeId })
          break
        case 'sidebar-project:rename':
          ui.setPendingSidebarProjectCmd({ action: 'rename', id })
          break
        case 'sidebar-list:new-project':
          ui.setPendingSidebarListCmd({ action: 'new-project' })
          break
        case 'sidebar-list:expand-all':
          ui.setPendingSidebarListCmd({ action: 'expand-all' })
          break
        case 'sidebar-list:collapse-all':
          ui.setPendingSidebarListCmd({ action: 'collapse-all' })
          break
        case 'group-view:new-group':
          ui.setPendingGroupViewCmd({ action: 'new-group' })
          break
        case 'group-view:new-project':
          ui.setPendingGroupViewCmd({ action: 'new-project' })
          break
        case 'group-view:expand-all':
          ui.setPendingGroupViewCmd({ action: 'expand-all' })
          break
        case 'group-view:collapse-all':
          ui.setPendingGroupViewCmd({ action: 'collapse-all' })
          break
        case 'group-header:new-project':
          ui.setPendingGroupViewCmd({ action: 'new-project-in-group', id, groupName: extra?.groupName })
          break
        case 'group-header:rename':
          ui.setPendingGroupViewCmd({ action: 'rename-group', id, groupName: extra?.groupName })
          break
        case 'group-header:edit':
          ui.setPendingGroupViewCmd({ action: 'edit-group', id, groupName: extra?.groupName })
          break
        case 'group-header:delete':
          ui.setPendingGroupViewCmd({ action: 'delete-group', id, groupName: extra?.groupName })
          break
        case 'group-project:rename':
          ui.setPendingGroupViewCmd({ action: 'rename-project', id })
          break
        case 'project:toggleFavourite':
          api.getProjectById(id).then((updated) => {
            if (updated) projects.patchProject(updated)
          })
          break
        case 'linked-path:copy':
          ui.showCopyNotification(`Path copied: ${extra?.path ?? ''}`)
          break
        case 'copy-notification':
          ui.showCopyNotification(extra?.text ?? '', extra?.kind as 'copy' | 'warning' | undefined)
          break
        case 'open-error':
          ui.showErrorNotification(extra?.message ?? 'Could not open file')
          break
      }
    }
    const unsubIpc = api.onContextMenuAction(handleAction)
    const unsubBus = onAction(handleAction)
    return () => { unsubIpc(); unsubBus() }
  }, [])

  useEffect(() => {
    function triggerBack() {
      const ui = useUIStore.getState()
      ui.selectResource(null)
      ui.setProjectInfoPanelOpen(false)
      if (ui.activeGroupId !== null) {
        // Group context: back button navigates to group home screen
        if (ui.activePage !== 'home') {
          ui.setActivePage('home')
        }
      } else {
        ui.dispatchHomeNav('restore')
        if (ui.activePage !== 'home') {
          ui.setActivePage('home')
        }
      }
    }
    function onHomeKey(e: KeyboardEvent) {
      const homeKey = useSettingsStore.getState().settings.homeKey
      if (e.key !== homeKey) return
      const target = e.target as HTMLElement
      const isEditing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.getAttribute('contenteditable') === 'true'
      if (isEditing) return
      e.preventDefault()
      triggerBack()
    }
    function onMouseUp(e: MouseEvent) {
      if (e.button !== 3) return
      e.preventDefault()
      triggerBack()
    }
    document.addEventListener('keydown', onHomeKey)
    document.addEventListener('mouseup', onMouseUp)
    return () => {
      document.removeEventListener('keydown', onHomeKey)
      document.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!e.ctrlKey || e.key !== 'c') return
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
      if (window.getSelection()?.toString()) return
      const { selectedResourceId } = useUIStore.getState()
      if (!selectedResourceId) return
      const resource = Object.values(useResourceStore.getState().resourcesByProject)
        .flat()
        .find((r) => r.id === selectedResourceId)
      if (!resource) return
      const typeDef = useTypeStore.getState().types.find((t) => t.id === resource.type)
      const copyKey = typeDef?.copyFieldKey ?? 'name'
      const copyField = typeDef?.fields.find((f) => f.key === copyKey)
      let value: string
      if (copyKey === 'name') {
        value = resource.name
      } else if (copyKey === 'content') {
        value = resource.content
      } else {
        value = resource.extra[`${resource.type}__${copyKey}`] ?? resource.extra[copyKey] ?? ''
      }
      e.preventDefault()
      if (!value) {
        useUIStore.getState().showCopyNotification(
          copyKey === 'name' ? 'Name is empty' : `${copyField?.name ?? 'Field'} is empty`,
          'warning',
        )
        return
      }
      if (copyField?.type === 'linked_files') {
        try {
          const entries = JSON.parse(value) as { path: string; kind: string }[]
          const paths = entries.map((e) => e.path).filter(Boolean)
          copyPathsWithNotification(paths)
        } catch {
          // ignore parse errors
        }
      } else {
        copyWithNotification(value)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  async function handleConfirm() {
    if (!confirmPayload) return
    const ui = useUIStore.getState()
    const resources = useResourceStore.getState()
    const projects = useProjectStore.getState()

    if (confirmPayload.type === 'resource') {
      await api.deleteResource(confirmPayload.id)
      resources.removeFromStore(confirmPayload.id)
      ui.markResourceDeleted(confirmPayload.id)
      if (ui.selectedResourceId === confirmPayload.id) ui.selectResource(null)
    } else {
      await api.deleteProject(confirmPayload.id)
      projects.removeFromStore(confirmPayload.id)
      if (typeof ui.activePage === 'object' && ui.activePage.projectId === confirmPayload.id) {
        ui.setActivePage('home')
      }
    }
    setConfirmPayload(null)
  }

  const confirmTitle = confirmPayload?.type === 'resource' ? 'Delete resource' : 'Delete project'
  const confirmMessage = confirmPayload
    ? confirmPayload.type === 'resource'
      ? `Delete "${confirmPayload.name}"? This action cannot be undone.`
      : `Delete "${confirmPayload.name}"? All resources in this project will also be deleted. This cannot be undone.`
    : ''

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }} className="bg-gray-900 text-gray-100">
      <Titlebar />
      <div className="flex w-full overflow-hidden" style={{ flex: 1, minHeight: 0 }}>
        <div ref={sidebarContainerRef} style={{ width: sidebarCollapsed ? 56 : sidebarWidth, flexShrink: 0, overflow: 'hidden', alignSelf: 'stretch', transition: 'width 220ms cubic-bezier(0.4, 0, 0.2, 1)' }}>
          <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebarCollapsed} />
        </div>
        {!sidebarCollapsed && (
          <PanelDragHandle onMouseDown={(e) => startResize(e, 'sidebar', sidebarWidth)} />
        )}
        <MainPanel />
        {showRightPanel && (
          <>
            <PanelDragHandle onMouseDown={(e) => startResize(e, 'metadata', metadataWidth)} />
            <div ref={metadataContainerRef} style={{ width: metadataWidth, flexShrink: 0, height: '100%', overflow: 'hidden' }}>
              {selectedResourceId !== null && <MetadataPanel />}
              {showProjectInfo && <ProjectInfoPanel projectId={activeProjectId!} />}
              {showMultiSelectPanel && <MultiSelectTagPanel />}
            </div>
          </>
        )}
        <GlobalEditModals />
        <AppNotificationStack />
        <WatcherToastStack />
        {confirmPayload && (
          <ConfirmDialog
            title={confirmTitle}
            message={confirmMessage}
            onConfirm={handleConfirm}
            onCancel={() => setConfirmPayload(null)}
          />
        )}
      </div>
    </div>
  )
}
