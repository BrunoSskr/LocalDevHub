import React, { useState } from 'react'
import { api } from '../../utils/ipc'
import { useResourceStore } from '../../store/resourceStore'
import { ConfirmDialog } from '../common/ConfirmDialog'
import type { Resource } from '../../types'

interface MissingFilePromptProps {
  resource: Resource
  onPathUpdated: () => void
  onRemoved: () => void
}

export function MissingFilePrompt({ resource, onPathUpdated, onRemoved }: MissingFilePromptProps) {
  const { updateResource, deleteResource } = useResourceStore()
  const [confirmRemove, setConfirmRemove] = useState(false)

  async function handleUpdatePath() {
    const newPath = await api.selectFile()
    if (!newPath) return
    await updateResource(resource.id, { content: newPath, isMissing: false })
    onPathUpdated()
  }

  async function handleIgnore() {
    await deleteResource(resource.id)
    onRemoved()
  }

  async function handleRemove() {
    await deleteResource(resource.id)
    onRemoved()
  }

  return (
    <>
      <div className="mx-4 mt-3 border border-red-800 bg-red-950/30 p-3 flex flex-col gap-2 flex-shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="text-red-400 text-sm leading-none">⚠</span>
          <span className="text-xs text-red-300 font-medium">File not found at saved path</span>
        </div>
        <p className="text-micro font-mono text-gray-400 break-all leading-relaxed">{resource.content}</p>
        <div className="flex gap-1.5">
          <button
            onClick={handleUpdatePath}
            className="text-xs text-gray-300 hover:text-blue-400 px-2 py-0.5 border border-gray-600 hover:border-blue-600"
          >
            Update path
          </button>
          <button
            onClick={handleIgnore}
            className="text-xs text-gray-400 hover:text-red-400 px-2 py-0.5 border border-gray-700 hover:border-red-600"
          >
            Ignore
          </button>
          <button
            onClick={() => setConfirmRemove(true)}
            className="text-xs text-gray-400 hover:text-red-400 px-2 py-0.5 border border-gray-700 hover:border-red-600"
          >
            Remove
          </button>
        </div>
      </div>

      {confirmRemove && (
        <ConfirmDialog
          title="Remove resource"
          message="Remove this resource? This cannot be undone."
          confirmLabel="Remove"
          onConfirm={handleRemove}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </>
  )
}
