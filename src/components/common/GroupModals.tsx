import React, { useState } from 'react'
import { ProjectTagInput } from './ProjectTagInput'

// ─── Edit group modal ─────────────────────────────────────────────────────────

interface EditGroupModalProps {
  initialName: string
  initialTags: string[]
  allGroupTagNames: string[]
  onClose: () => void
  /** Called with the new name + tags. Parent persists and refreshes. */
  onSave: (newName: string, newTags: string[]) => Promise<void> | void
}

export function EditGroupModal({
  initialName,
  initialTags,
  allGroupTagNames,
  onClose,
  onSave,
}: EditGroupModalProps) {
  const [name, setName] = useState(initialName)
  const [tags, setTags] = useState(initialTags)
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    const trimmed = name.trim()
    if (!trimmed) return
    setSaving(true)
    try {
      await onSave(trimmed, tags)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-[var(--z-modal-nested)]"
      onClick={onClose}
    >
      <div
        className="bg-gray-800 border border-gray-700 p-4 max-w-[300px] w-full mx-4"
        style={{ borderRadius: 'var(--card-radius)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm font-semibold text-gray-100 mb-3">Edit group</p>
        <div className="flex flex-col gap-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Name</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') handleSave()
                if (e.key === 'Escape') onClose()
              }}
              className="w-full bg-gray-900 border border-gray-600 focus:border-blue-400 px-2 py-1.5 text-sm text-gray-100 focus:outline-none"
              style={{ borderRadius: 'var(--border-radius-md)' }}
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Tags</label>
            <ProjectTagInput
              value={tags}
              onChange={setTags}
              allTags={allGroupTagNames}
            />
          </div>
        </div>
        <div className="flex gap-2 justify-end mt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-gray-300 hover:text-gray-100 border border-gray-600 hover:border-gray-500"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-3 py-1.5 text-xs btn-primary"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Delete group confirm ─────────────────────────────────────────────────────

interface DeleteGroupConfirmProps {
  groupName: string
  projectCount: number
  /** deleteProjects: also delete the group's projects + their resources (vs. keep & ungroup). */
  onConfirm: (deleteProjects: boolean) => Promise<void> | void
  onCancel: () => void
}

export function DeleteGroupConfirm({
  groupName,
  projectCount,
  onConfirm,
  onCancel,
}: DeleteGroupConfirmProps) {
  const [deleteProjects, setDeleteProjects] = useState(false)
  const plural = projectCount === 1 ? '' : 's'

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-[var(--z-modal-nested)]"
      onClick={onCancel}
    >
      <div
        className="bg-gray-800 border border-gray-700 p-4 max-w-[320px] w-full mx-4 overflow-hidden"
        style={{ borderRadius: 'var(--card-radius)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm text-gray-100 mb-1">
          Delete group <strong>{groupName}</strong>?
        </p>
        {projectCount > 0 ? (
          <div className="mt-2 mb-4">
            <label className="flex items-start gap-2 text-xs text-gray-200 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteProjects}
                onChange={(e) => setDeleteProjects(e.target.checked)}
                className="mt-0.5"
              />
              <span>Also delete the {projectCount} project{plural} and all their resources</span>
            </label>
            <p className="text-xs text-gray-400 mt-2">
              {deleteProjects
                ? `${projectCount} project${plural} and everything in them will be permanently deleted.`
                : `${projectCount} project${plural} will be kept and moved to Ungrouped.`}
            </p>
          </div>
        ) : (
          <p className="text-xs text-gray-400 mb-4">The group is empty and will be removed.</p>
        )}
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-xs text-gray-300 hover:text-gray-100 border border-gray-600 hover:border-gray-500"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(deleteProjects)}
            className="px-3 py-1.5 text-xs btn-danger"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            {deleteProjects && projectCount > 0 ? 'Delete everything' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
