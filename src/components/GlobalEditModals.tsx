import React, { useEffect, useRef, useState } from 'react'
import { useUIStore } from '../store/uiStore'
import { useResourceStore } from '../store/resourceStore'
import { useProjectStore } from '../store/projectStore'
import { useTypeStore } from '../store/typeStore'
import { ResourceForm } from './resources/ResourceForm'
import { ProjectForm } from './projects/ProjectForm'
import { TypeEditor } from '../pages/Types'
import { ShellImportModal } from './shell/ShellImportModal'
import { ShellBulkModal, type BulkItem } from './shell/ShellBulkModal'
import { api } from '../utils/ipc'
import type { Resource, Project } from '../types'

type ShellState =
  | { mode: 'import'; path: string; fileId: string | null }
  | { mode: 'bulk'; items: BulkItem[] }
  | null

export function GlobalEditModals() {
  const { editingResourceId, editingProjectId, editingTypeId, editingTypeProjectContext, setEditingResource, setEditingProject, setEditingType } = useUIStore()
  const { resourcesByProject } = useResourceStore()
  const { projects } = useProjectStore()
  const { types, fetchTypes } = useTypeStore()
  const [resource, setResource] = useState<Resource | null>(null)
  const [project, setProject] = useState<Project | null>(null)

  // Shell path dispatch
  const pendingShellPaths = useUIStore((s) => s.pendingShellPaths)
  const [shellState, setShellState] = useState<ShellState>(null)
  const resolvingRef = useRef(false)

  useEffect(() => {
    if (!editingResourceId) { setResource(null); return }
    for (const resources of Object.values(resourcesByProject)) {
      const found = resources.find((r) => r.id === editingResourceId)
      if (found) { setResource(found); return }
    }
    api.getResourceById(editingResourceId).then(setResource)
  }, [editingResourceId, resourcesByProject])

  useEffect(() => {
    if (!editingProjectId) { setProject(null); return }
    setProject(projects.find((p) => p.id === editingProjectId) ?? null)
  }, [editingProjectId, projects])

  useEffect(() => {
    if (editingTypeId && types.length === 0) fetchTypes()
  }, [editingTypeId])

  // Resolve shell paths as soon as they arrive
  useEffect(() => {
    if (!pendingShellPaths || resolvingRef.current) return
    resolvingRef.current = true
    const items = pendingShellPaths
    useUIStore.getState().setPendingShellPaths(null)

    api.findResourcesByShellPaths(items).then((resolved) => {
      resolvingRef.current = false
      if (resolved.length === 0) return

      if (resolved.length === 1) {
        const { path, resourceId } = resolved[0]
        const fileId = items[0].fileId

        if (!resourceId) {
          // Case A — single new item
          setShellState({ mode: 'import', path, fileId })
        } else {
          // Case B — single existing item
          handleCaseB(resourceId)
        }
      } else {
        // Case C — multiple items
        const bulkItems: BulkItem[] = resolved.map(({ path, resourceId }) => ({
          path,
          fileId: items.find((i) => i.path === path)?.fileId ?? null,
          resourceId,
        }))
        setShellState({ mode: 'bulk', items: bulkItems })
      }
    }).catch(() => { resolvingRef.current = false })
  }, [pendingShellPaths])

  function handleCaseB(resourceId: string) {
    const ui = useUIStore.getState()
    // Signal AppLayout to expand the sidebar (no-op if already expanded)
    ui.triggerShellExpandSidebar()
    api.getResourceById(resourceId).then((res) => {
      if (!res) return
      ui.setActivePage({ type: 'project', projectId: res.projectId })
      // setActivePage clears animationTarget — set it in next tick
      setTimeout(() => {
        ui.setAnimationTarget({ resourceId: res.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
      }, 0)
      ui.selectResource(res.id)
      ui.setEditingResource(res.id)
    })
  }

  const editingType = editingTypeId ? (types.find((t) => t.id === editingTypeId) ?? null) : null

  return (
    <>
      {editingResourceId && resource && (
        <ResourceForm
          projectId={resource.projectId}
          resource={resource}
          onClose={() => setEditingResource(null)}
          onSaved={() => setEditingResource(null)}
        />
      )}
      {editingProjectId && project && (
        <ProjectForm
          project={project}
          onClose={() => setEditingProject(null)}
          onSaved={() => setEditingProject(null)}
        />
      )}
      {editingTypeId && editingType && (
        <TypeEditor
          typeToEdit={editingType}
          projectId={editingTypeProjectContext}
          onClose={() => setEditingType(null)}
          onSaved={() => { setEditingType(null); fetchTypes() }}
        />
      )}
      {shellState?.mode === 'import' && (
        <ShellImportModal
          filePath={shellState.path}
          fileId={shellState.fileId}
          onClose={() => setShellState(null)}
          onDone={() => setShellState(null)}
        />
      )}
      {shellState?.mode === 'bulk' && (
        <ShellBulkModal
          items={shellState.items}
          onClose={() => setShellState(null)}
          onDone={() => setShellState(null)}
        />
      )}
    </>
  )
}
