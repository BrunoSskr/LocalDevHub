import React, { useMemo, useRef, useState } from 'react'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useProjectStore } from '../../store/projectStore'
import { useGroupStore } from '../../store/groupStore'
import { useLabelTagStore } from '../../store/labelTagStore'
import { api } from '../../utils/ipc'
import { XIcon } from '../common/Icon'
import { ProjectTagInput } from '../common/ProjectTagInput'
import { ColorPicker } from '../common/ColorPicker'
import type { Project } from '../../types'
import { DEFAULT_PROJECT_COLOR } from '../../types/colors'

interface Props {
  project?: Project
  onClose: () => void
  onCreated?: (project: Project) => void
  onSaved?: () => void
}

export function ProjectForm({ project, onClose, onCreated, onSaved }: Props) {
  const isEdit = !!project
  const { createProject, updateProject } = useProjectStore()

  const [name, setName] = useState(project?.name ?? '')
  const [description, setDescription] = useState(project?.description ?? '')
  const [color, setColor] = useState(project?.color ?? DEFAULT_PROJECT_COLOR)
  const [groupName, setGroupName] = useState(project?.groupName ?? '')
  const [projectTags, setProjectTags] = useState<string[]>(project?.projectTags ?? [])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const trapRef = useFocusTrap<HTMLDivElement>(true)

  // Suggestion lists from the shared live stores
  const dbGroups = useGroupStore((s) => s.groups)
  const groupSuggestions = useMemo(() => dbGroups.map((g) => g.name), [dbGroups])
  const projectTagEntries = useLabelTagStore((s) => s.projectTags)
  const allProjectTagNames = useMemo(() => projectTagEntries.map((t) => t.name), [projectTagEntries])
  const [groupDropdownOpen, setGroupDropdownOpen] = useState(false)
  const [groupCursor, setGroupCursor] = useState(-1)
  const groupInputRef = useRef<HTMLInputElement>(null)

  const filteredGroupSuggestions = groupName.trim()
    ? groupSuggestions.filter(
        (g) => g.toLowerCase().includes(groupName.toLowerCase()) && g !== groupName,
      )
    : []

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) { setError('Name is required'); return }
    setLoading(true)
    try {
      // The store actions patch optimistically; data events confirm
      if (isEdit) {
        await updateProject(project.id, { name: name.trim(), description, color, groupName })
        await api.setProjectTags(project.id, projectTags)
        onSaved?.()
      } else {
        const created = await createProject({ name: name.trim(), description, color, groupName, projectTags })
        onCreated?.(created)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div ref={trapRef} role="dialog" aria-modal="true" className="bg-gray-800 border border-gray-700 w-[420px] max-h-[90vh] flex flex-col overflow-hidden" style={{ borderRadius: 'var(--border-radius-lg)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-700 flex-shrink-0">
          <h2 className="text-sm font-semibold text-gray-100">
            {isEdit ? 'Edit project' : 'New project'}
          </h2>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-100 flex items-center">
            <XIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-5 overflow-y-auto [scrollbar-gutter:stable]">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Name</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => { setName(e.target.value); setError('') }}
              className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
              placeholder="My Project"
            />
            {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">Description <span className="text-gray-400">(optional)</span></label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
              placeholder="Short description"
            />
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">Color</label>
            <ColorPicker value={color} onChange={setColor} />
          </div>

          <div className="relative">
            <label className="block text-xs text-gray-400 mb-1">Group <span className="text-gray-400">(optional)</span></label>
            <input
              ref={groupInputRef}
              value={groupName}
              onChange={(e) => {
                setGroupName(e.target.value)
                setGroupDropdownOpen(true)
                setGroupCursor(-1)
              }}
              onFocus={() => setGroupDropdownOpen(true)}
              onBlur={() => setTimeout(() => setGroupDropdownOpen(false), 150)}
              onKeyDown={(e) => {
                if (e.key === 'Tab' && groupDropdownOpen && filteredGroupSuggestions.length > 0) {
                  e.preventDefault()
                  if (e.shiftKey) {
                    setGroupCursor((c) => (c <= 0 ? filteredGroupSuggestions.length - 1 : c - 1))
                  } else {
                    setGroupCursor((c) => (c >= filteredGroupSuggestions.length - 1 ? 0 : c + 1))
                  }
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  if (groupCursor >= 0) {
                    setGroupName(filteredGroupSuggestions[groupCursor])
                  }
                  setGroupDropdownOpen(false)
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setGroupCursor((c) => Math.min(c + 1, filteredGroupSuggestions.length - 1))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setGroupCursor((c) => Math.max(c - 1, -1))
                } else if (e.key === 'Escape') {
                  setGroupDropdownOpen(false)
                  setGroupCursor(-1)
                }
              }}
              className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
              placeholder="e.g. CompanyA, Personal, Internal Tools"
            />
            {groupDropdownOpen && filteredGroupSuggestions.length > 0 && (
              <div className="absolute z-50 left-0 right-0 top-full mt-0.5 bg-gray-800 border border-gray-600 max-h-[160px] overflow-y-auto [scrollbar-gutter:stable]">
                {filteredGroupSuggestions.map((g, i) => (
                  <button
                    key={g}
                    type="button"
                    onMouseDown={() => {
                      setGroupName(g)
                      setGroupDropdownOpen(false)
                    }}
                    className={`w-full text-left px-3 py-1.5 text-sm ${
                      i === groupCursor ? 'bg-gray-700 text-gray-100' : 'text-gray-300 hover:bg-gray-700'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">Project labels <span className="text-gray-400">(optional)</span></label>
            <ProjectTagInput
              value={projectTags}
              onChange={setProjectTags}
              allTags={allProjectTagNames}
            />
          </div>

          <div className="flex gap-2 justify-end pt-1 flex-shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-sm btn-ghost"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-3 py-1.5 text-sm btn-primary"
            >
              {isEdit ? 'Save' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
