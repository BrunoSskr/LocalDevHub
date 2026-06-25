import React, { useState } from 'react'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useProjectStore } from '../../store/projectStore'
import { useResourceStore } from '../../store/resourceStore'
import { useUIStore } from '../../store/uiStore'
import { api } from '../../utils/ipc'
import { TagInput } from '../common/TagInput'
import { ProjectGroupSelector, type ProjectGroupValue } from './ProjectGroupSelector'
import { XIcon } from '../common/Icon'

export interface BulkItem {
  path: string
  fileId: string | null
  resourceId: string | null
}

interface Props {
  items: BulkItem[]
  onClose: () => void
  onDone: () => void
}

interface ItemResult {
  path: string
  status: 'imported' | 'moved' | 'retagged' | 'skipped' | 'error'
  error?: string
}

export function ShellBulkModal({ items, onClose, onDone }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>(true)
  const { projects, createProject } = useProjectStore()
  const { createResource } = useResourceStore()
  const ui = useUIStore.getState()

  const newCount = items.filter((i) => !i.resourceId).length
  const existingCount = items.filter((i) => !!i.resourceId).length

  const [pg, setPg] = useState<ProjectGroupValue>({ projectId: null, projectName: '', groupName: '' })
  const [tags, setTags] = useState<string[]>([])
  const [pgError, setPgError] = useState('')
  const [saving, setSaving] = useState(false)
  const [results, setResults] = useState<ItemResult[] | null>(null)

  function validate(): boolean {
    if (!pg.projectId && !pg.projectName.trim()) {
      setPgError('Project is required')
      return false
    }
    setPgError('')
    return true
  }

  async function resolveProjectId(): Promise<string> {
    if (pg.projectId) {
      const existing = projects.find((p) => p.id === pg.projectId)
      if (existing && existing.groupName !== pg.groupName) {
        await api.updateProject(pg.projectId, { groupName: pg.groupName })
      }
      return pg.projectId
    }
    if (pg.groupName.trim()) {
      const groups = await api.getGroups()
      if (!groups.some((g) => g.name === pg.groupName)) {
        await api.createGroup(pg.groupName)
      }
    }
    const created = await createProject({ name: pg.projectName.trim(), groupName: pg.groupName })
    return created.id
  }

  async function handleSubmit() {
    if (!validate()) return
    setSaving(true)
    const out: ItemResult[] = []
    try {
      const projectId = await resolveProjectId()

      for (const item of items) {
        const basename = item.path.split(/[\\/]/).pop() ?? item.path
        try {
          if (!item.resourceId) {
            // New item — import
            const resource = await createResource({
              projectId,
              type: 'file',
              name: basename,
              content: item.path,
            })
            if (tags.length > 0) {
              await api.setResourceTags(resource.id, tags)
            }
            out.push({ path: item.path, status: 'imported' })
          } else {
            // Existing item — move + retag
            const existing = await api.getResourceById(item.resourceId)
            let status: ItemResult['status'] = 'retagged'
            if (existing && existing.projectId !== projectId) {
              await api.updateResource(item.resourceId, { projectId })
              status = 'moved'
            }
            await api.setResourceTags(item.resourceId, tags)
            out.push({ path: item.path, status })
          }
        } catch (err) {
          out.push({ path: item.path, status: 'error', error: String(err) })
        }
      }

      setResults(out)

      const imported = out.filter((r) => r.status === 'imported').length
      const moved = out.filter((r) => r.status === 'moved').length
      const retagged = out.filter((r) => r.status === 'retagged').length
      const errors = out.filter((r) => r.status === 'error').length

      const parts: string[] = []
      if (imported) parts.push(`${imported} imported`)
      if (moved) parts.push(`${moved} moved`)
      if (retagged) parts.push(`${retagged} retagged`)
      if (errors) parts.push(`${errors} failed`)

      if (errors === 0) {
        ui.showCopyNotification(parts.join(' · '))
        onDone()
      }
      // If there were errors keep the modal open to show the result list
    } catch (err) {
      ui.showErrorNotification('Bulk operation failed', String(err))
    } finally {
      setSaving(false)
    }
  }

  const doneWithErrors = results !== null && results.some((r) => r.status === 'error')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div
        ref={trapRef}
        className="bg-gray-800 border border-gray-700 w-full max-w-lg flex flex-col max-h-[90vh]"
        style={{ borderRadius: 'var(--card-radius)' }}
        role="dialog"
        aria-modal="true"
        aria-label="Bulk import / edit"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-700 flex-shrink-0">
          <h2 className="text-sm font-semibold text-gray-100">
            Bulk import / edit — {items.length} items
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-200 p-1"
            aria-label="Close"
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-4 px-5 py-4 overflow-y-auto flex-1">
          {/* Summary chips */}
          <div className="flex gap-2 flex-wrap text-xs">
            {newCount > 0 && (
              <span className="px-2 py-0.5 rounded bg-blue-900/50 text-blue-300 border border-blue-700">
                {newCount} new
              </span>
            )}
            {existingCount > 0 && (
              <span className="px-2 py-0.5 rounded bg-amber-900/50 text-amber-300 border border-amber-700">
                {existingCount} existing (will move + retag)
              </span>
            )}
          </div>

          {/* Item list */}
          <div className="bg-gray-900/60 border border-gray-700 rounded max-h-28 overflow-y-auto">
            {items.map((item) => {
              const result = results?.find((r) => r.path === item.path)
              return (
                <div
                  key={item.path}
                  className="flex items-center gap-2 px-3 py-1 text-xs border-b border-gray-700/50 last:border-0"
                >
                  {result ? (
                    <span
                      className={
                        result.status === 'error'
                          ? 'text-red-400'
                          : result.status === 'imported'
                          ? 'text-green-400'
                          : 'text-blue-400'
                      }
                    >
                      {result.status === 'error' ? '✗' : '✓'}
                    </span>
                  ) : (
                    <span className={item.resourceId ? 'text-amber-400' : 'text-blue-400'}>
                      {item.resourceId ? '↻' : '+'}
                    </span>
                  )}
                  <span className="text-gray-300 font-mono truncate flex-1" title={item.path}>
                    {item.path.split(/[\\/]/).pop()}
                  </span>
                  {result?.status === 'error' && (
                    <span className="text-red-400 text-xs truncate max-w-32" title={result.error}>
                      {result.error}
                    </span>
                  )}
                </div>
              )
            })}
          </div>

          {!doneWithErrors && (
            <>
              {/* Project + Group */}
              <ProjectGroupSelector value={pg} onChange={setPg} projectError={pgError} />

              {/* Tags */}
              <div>
                <label className="block text-xs text-gray-400 mb-1">Tags</label>
                <p className="text-xs text-gray-500 mb-1">
                  Applied to all items. For existing items, replaces current tags.
                </p>
                <TagInput value={tags} onChange={setTags} />
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-gray-700 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-sm text-gray-300 hover:text-gray-100"
          >
            {doneWithErrors ? 'Close' : 'Cancel'}
          </button>
          {!doneWithErrors && (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              className="px-4 py-1.5 text-sm btn-primary"
            >
              {saving ? 'Processing…' : `Apply to ${items.length} items`}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
