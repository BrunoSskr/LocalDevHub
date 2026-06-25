import React, { useEffect, useRef, useState } from 'react'
import { useProjectStore } from '../../store/projectStore'
import { api } from '../../utils/ipc'
import type { GroupRecord, Project } from '../../types'

export interface ProjectGroupValue {
  projectId: string | null
  projectName: string
  groupName: string
}

interface Props {
  value: ProjectGroupValue
  onChange: (v: ProjectGroupValue) => void
  projectError?: string
}

export function ProjectGroupSelector({ value, onChange, projectError }: Props) {
  const projects = useProjectStore((s) => s.projects)
  const [groups, setGroups] = useState<GroupRecord[]>([])
  const [projectInput, setProjectInput] = useState('')
  const [groupInput, setGroupInput] = useState('')
  const [projectOpen, setProjectOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const projectRef = useRef<HTMLDivElement>(null)
  const groupRef = useRef<HTMLDivElement>(null)

  // Keep input text in sync when value changes externally
  useEffect(() => {
    setProjectInput(
      value.projectId
        ? (projects.find((p) => p.id === value.projectId)?.name ?? value.projectName)
        : value.projectName,
    )
    setGroupInput(value.groupName)
  }, [value.projectId, value.projectName, value.groupName])

  useEffect(() => {
    api.getGroups().then(setGroups)
  }, [])

  // Close dropdowns on outside click
  useEffect(() => {
    function handle(e: MouseEvent) {
      if (projectRef.current && !projectRef.current.contains(e.target as Node)) setProjectOpen(false)
      if (groupRef.current && !groupRef.current.contains(e.target as Node)) setGroupOpen(false)
    }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [])

  // ── Project ────────────────────────────────────────────────────────────────

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(projectInput.toLowerCase()),
  )
  const showCreateProject =
    projectInput.trim().length > 0 &&
    !projects.some((p) => p.name.toLowerCase() === projectInput.trim().toLowerCase())

  function handleProjectInputChange(text: string) {
    setProjectInput(text)
    onChange({ ...value, projectId: null, projectName: text })
    setProjectOpen(true)
  }

  function selectProject(p: Project) {
    setProjectInput(p.name)
    setGroupInput(p.groupName)
    setProjectOpen(false)
    onChange({ projectId: p.id, projectName: p.name, groupName: p.groupName })
  }

  function confirmCreateProject() {
    const name = projectInput.trim()
    if (!name) return
    setProjectOpen(false)
    onChange({ ...value, projectId: null, projectName: name })
  }

  // ── Group ──────────────────────────────────────────────────────────────────

  const filteredGroups = groups.filter((g) =>
    g.name.toLowerCase().includes(groupInput.toLowerCase()),
  )
  const showCreateGroup =
    groupInput.trim().length > 0 &&
    !groups.some((g) => g.name.toLowerCase() === groupInput.trim().toLowerCase())

  function handleGroupInputChange(text: string) {
    setGroupInput(text)
    onChange({ ...value, groupName: text })
    setGroupOpen(true)
  }

  function selectGroup(g: GroupRecord) {
    setGroupInput(g.name)
    setGroupOpen(false)
    onChange({ ...value, groupName: g.name })
  }

  function confirmCreateGroup() {
    const name = groupInput.trim()
    setGroupOpen(false)
    onChange({ ...value, groupName: name })
  }

  function clearGroup() {
    setGroupInput('')
    setGroupOpen(false)
    onChange({ ...value, groupName: '' })
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Project */}
      <div>
        <label className="block text-xs text-gray-400 mb-1">
          Project <span className="text-red-400">*</span>
        </label>
        <div ref={projectRef} className="relative">
          <input
            value={projectInput}
            onChange={(e) => handleProjectInputChange(e.target.value)}
            onFocus={() => setProjectOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); confirmCreateProject() }
              if (e.key === 'Escape') setProjectOpen(false)
            }}
            placeholder="Select or create a project…"
            className={`w-full bg-gray-900 border px-2 py-1.5 text-sm text-gray-100 focus:outline-none ${
              projectError ? 'border-red-500' : 'border-gray-600 focus:border-blue-400'
            }`}
          />
          {projectOpen && (filteredProjects.length > 0 || showCreateProject) && (
            <div className="absolute z-50 w-full bg-gray-800 border border-gray-600 shadow-lg mt-0.5 max-h-44 overflow-y-auto">
              {filteredProjects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onMouseDown={() => selectProject(p)}
                  className="w-full text-left px-3 py-1.5 text-sm text-gray-100 hover:bg-gray-700 flex items-center gap-2"
                >
                  <span
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: p.color }}
                  />
                  <span className="truncate">{p.name}</span>
                  {p.groupName && (
                    <span className="text-xs text-gray-500 flex-shrink-0">({p.groupName})</span>
                  )}
                </button>
              ))}
              {showCreateProject && (
                <button
                  type="button"
                  onMouseDown={confirmCreateProject}
                  className="w-full text-left px-3 py-1.5 text-sm text-blue-400 hover:bg-gray-700"
                >
                  Create project "{projectInput.trim()}"
                </button>
              )}
            </div>
          )}
        </div>
        {projectError && <p className="text-xs text-red-400 mt-1">{projectError}</p>}
      </div>

      {/* Group */}
      <div>
        <label className="block text-xs text-gray-400 mb-1">Group <span className="text-gray-500">(optional)</span></label>
        <div ref={groupRef} className="relative">
          <input
            value={groupInput}
            onChange={(e) => handleGroupInputChange(e.target.value)}
            onFocus={() => setGroupOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); confirmCreateGroup() }
              if (e.key === 'Escape') setGroupOpen(false)
            }}
            placeholder="Select or create a group, or leave empty (ungrouped)…"
            className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
          />
          {groupOpen && (filteredGroups.length > 0 || showCreateGroup || groupInput.trim().length > 0) && (
            <div className="absolute z-50 w-full bg-gray-800 border border-gray-600 shadow-lg mt-0.5 max-h-44 overflow-y-auto">
              <button
                type="button"
                onMouseDown={clearGroup}
                className="w-full text-left px-3 py-1.5 text-sm text-gray-400 italic hover:bg-gray-700"
              >
                (Ungrouped)
              </button>
              {filteredGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onMouseDown={() => selectGroup(g)}
                  className="w-full text-left px-3 py-1.5 text-sm text-gray-100 hover:bg-gray-700"
                >
                  {g.name}
                </button>
              ))}
              {showCreateGroup && (
                <button
                  type="button"
                  onMouseDown={confirmCreateGroup}
                  className="w-full text-left px-3 py-1.5 text-sm text-blue-400 hover:bg-gray-700"
                >
                  Create group "{groupInput.trim()}"
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
