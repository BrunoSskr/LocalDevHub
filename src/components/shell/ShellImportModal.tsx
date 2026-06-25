import React, { useState } from 'react'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useProjectStore } from '../../store/projectStore'
import { useResourceStore } from '../../store/resourceStore'
import { useUIStore } from '../../store/uiStore'
import { api } from '../../utils/ipc'
import { TagInput } from '../common/TagInput'
import { ProjectGroupSelector, type ProjectGroupValue } from './ProjectGroupSelector'
import { XIcon } from '../common/Icon'

interface Props {
  filePath: string
  fileId: string | null
  onClose: () => void
  onDone: () => void
}

export function ShellImportModal({ filePath, fileId, onClose, onDone }: Props) {
  const trapRef = useFocusTrap<HTMLDivElement>(true)
  const { projects, createProject } = useProjectStore()
  const { createResource } = useResourceStore()
  const ui = useUIStore.getState()

  const defaultName = filePath.split(/[\\/]/).pop() ?? filePath

  const [pg, setPg] = useState<ProjectGroupValue>({ projectId: null, projectName: '', groupName: '' })
  const [name, setName] = useState(defaultName)
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [pgError, setPgError] = useState('')
  const [saving, setSaving] = useState(false)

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
      // Existing project — if the group changed, update it
      const existing = projects.find((p) => p.id === pg.projectId)
      if (existing && existing.groupName !== pg.groupName) {
        await api.updateProject(pg.projectId, { groupName: pg.groupName })
      }
      return pg.projectId
    }
    // Create new project; ensure the group record exists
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
    try {
      const projectId = await resolveProjectId()
      const resource = await createResource({
        projectId,
        type: 'file',
        name: name.trim() || defaultName,
        description,
        content: filePath,
      })
      if (tags.length > 0) {
        await api.setResourceTags(resource.id, tags)
      }

      // Navigate to the new resource and open it for edit
      ui.setActivePage({ type: 'project', projectId })
      setTimeout(() => {
        ui.setAnimationTarget({ resourceId: resource.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
        ui.setEditingResource(resource.id)
      }, 50)

      onDone()
    } catch (err) {
      ui.showErrorNotification('Import failed', String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div
        ref={trapRef}
        className="bg-gray-800 border border-gray-700 w-full max-w-lg flex flex-col max-h-[90vh]"
        style={{ borderRadius: 'var(--card-radius)' }}
        role="dialog"
        aria-modal="true"
        aria-label="Import file as resource"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-700 flex-shrink-0">
          <h2 className="text-sm font-semibold text-gray-100">Import as resource</h2>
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
          {/* Path (read-only) */}
          <div>
            <label className="block text-xs text-gray-400 mb-1">File / folder</label>
            <div className="bg-gray-900 border border-gray-700 px-2 py-1.5 text-sm text-gray-400 font-mono truncate">
              {filePath}
            </div>
          </div>

          {/* Project + Group */}
          <ProjectGroupSelector value={pg} onChange={setPg} projectError={pgError} />

          {/* Name */}
          <div>
            <label className="block text-xs text-gray-400 mb-1">Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs text-gray-400 mb-1">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400 resize-none"
            />
          </div>

          {/* Tags */}
          <div>
            <label className="block text-xs text-gray-400 mb-1">Tags</label>
            <TagInput value={tags} onChange={setTags} />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-gray-700 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-sm text-gray-300 hover:text-gray-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="px-4 py-1.5 text-sm btn-primary"
          >
            {saving ? 'Importing…' : 'Import'}
          </button>
        </div>
      </div>
    </div>
  )
}
