import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useProjectStore } from '../../store/projectStore'
import { useResourceStore } from '../../store/resourceStore'
import { useGroupStore } from '../../store/groupStore'
import { useLabelTagStore } from '../../store/labelTagStore'
import { useTypeStore } from '../../store/typeStore'
import { useUIStore } from '../../store/uiStore'
import { ProjectTagInput } from '../common/ProjectTagInput'
import { TagChip } from '../common/TagChip'
import { ColorPicker } from '../common/ColorPicker'
import { InlineTextField, InlineTextArea } from '../common/InlineEditField'
import { api } from '../../utils/ipc'
import { StarIcon, XIcon } from '../common/Icon'
import type { UpdateProjectInput } from '../../types'

// ─── Group input with autocomplete ───────────────────────────────────────────

function GroupField({
  value,
  onSave,
  suggestions,
}: {
  value: string
  onSave: (v: string) => Promise<void>
  suggestions: string[]
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(-1)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => { if (!isEditing) setDraft(value) }, [value, isEditing])
  useEffect(() => {
    if (isEditing) { ref.current?.focus(); ref.current?.select() }
  }, [isEditing])

  const filtered = draft.trim()
    ? suggestions.filter((s) => s.toLowerCase().includes(draft.toLowerCase()) && s !== draft)
    : suggestions.filter((s) => s !== draft)

  async function commit(val: string) {
    setIsEditing(false)
    setOpen(false)
    const trimmed = val.trim()
    if (trimmed !== value.trim()) await onSave(trimmed)
  }

  if (isEditing) {
    return (
      <div className="relative -mx-2">
        <input
          ref={ref}
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setOpen(true); setCursor(-1) }}
          onBlur={() => setTimeout(() => commit(draft), 150)}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Tab' && open && filtered.length > 0) {
              e.preventDefault()
              if (e.shiftKey) {
                setCursor((c) => (c <= 0 ? filtered.length - 1 : c - 1))
              } else {
                setCursor((c) => (c >= filtered.length - 1 ? 0 : c + 1))
              }
            } else if (e.key === 'Enter') {
              e.preventDefault()
              commit(cursor >= 0 ? filtered[cursor] : draft)
            } else if (e.key === 'Escape') { setDraft(value); setIsEditing(false); setOpen(false); setCursor(-1) }
            else if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, filtered.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, -1)) }
          }}
          className="w-full bg-gray-800 border border-blue-500 px-2 py-0.5 text-xs text-gray-300 focus:outline-none"
          placeholder="No group"
        />
        {open && filtered.length > 0 && (
          <div className="absolute z-50 left-0 right-0 top-full mt-0.5 bg-gray-800 border border-gray-600 max-h-[120px] overflow-y-auto [scrollbar-gutter:stable]">
            {filtered.map((s, i) => (
              <button
                key={s}
                type="button"
                onMouseDown={() => commit(s)}
                className={`w-full text-left px-2 py-1 text-xs ${
                  i === cursor ? 'bg-gray-700 text-gray-100' : 'text-gray-300 hover:bg-gray-700'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      onClick={() => setIsEditing(true)}
      title="Click to edit"
      className="px-2 py-0.5 -mx-2 cursor-text rounded-sm hover:bg-white/5 transition-none text-xs text-gray-300"
    >
      {value || <span className="text-gray-400 italic">No group</span>}
    </div>
  )
}

// ─── Section wrapper ──────────────────────────────────────────────────────────

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-micro text-gray-500 uppercase tracking-wider">{label}</p>
      {children}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function ProjectInfoPanel({ projectId }: { projectId: string }) {
  const project = useProjectStore((s) => s.projects.find((p) => p.id === projectId))
  const { updateProject, toggleProjectFavourite } = useProjectStore()
  const setProjectInfoPanelOpen = useUIStore((s) => s.setProjectInfoPanelOpen)
  const { resourcesByProject, fetchByProject } = useResourceStore()
  const { types } = useTypeStore()

  // Suggestion lists from the shared live stores
  const dbGroups = useGroupStore((s) => s.groups)
  const groupNames = useMemo(() => dbGroups.map((g) => g.name), [dbGroups])
  const projectTagEntries = useLabelTagStore((s) => s.projectTags)
  const allProjectTagNames = useMemo(() => projectTagEntries.map((t) => t.name), [projectTagEntries])
  const [projectTags, setProjectTagsLocal] = useState<string[]>([])
  const [tagsEditing, setTagsEditing] = useState(false)
  const [draftTags, setDraftTags] = useState<string[]>([])

  useEffect(() => {
    if (!projectId) return
    if (!resourcesByProject[projectId]) {
      fetchByProject(projectId)
    }
  }, [projectId])

  // Sync local tags with project
  useEffect(() => {
    if (project) setProjectTagsLocal(project.projectTags ?? [])
  }, [project?.projectTags?.join(',')])

  if (!project) return null

  const resources = resourcesByProject[projectId] ?? []
  const typeCounts = resources.reduce<Record<string, number>>((acc, r) => {
    acc[r.type] = (acc[r.type] ?? 0) + 1
    return acc
  }, {})
  const stats = {
    total: resources.length,
    byType: Object.entries(typeCounts).map(([typeId, count]) => ({
      typeId,
      count,
      name: types.find((t) => t.id === typeId)?.name ?? typeId,
    })),
  }

  async function save(data: UpdateProjectInput) {
    await updateProject(projectId, data)
  }

  async function saveProjectTags(tags: string[]) {
    // The project-updated data event refreshes the store
    await api.setProjectTags(projectId, tags)
  }

  function activateTags() {
    setDraftTags(projectTags)
    setTagsEditing(true)
  }

  async function handleTagsBlur(e: React.FocusEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setTagsEditing(false)
    const current = [...projectTags].sort().join(',')
    const next = [...draftTags].sort().join(',')
    if (current !== next) {
      await saveProjectTags(draftTags)
    }
  }

  return (
    <div className="w-full h-full border-l border-gray-700 flex flex-col bg-gray-900 overflow-hidden">

      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-700 flex-shrink-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: project.color }} />
          <p className="text-micro text-gray-500 uppercase tracking-wider flex-1">Project</p>
          <button
            onClick={() => toggleProjectFavourite(projectId)}
            title={project.isFavourite ? 'Remove from favourites' : 'Add to favourites'}
            aria-label={project.isFavourite ? 'Remove from favourites' : 'Add to favourites'}
            className="flex-shrink-0 flex items-center hover:opacity-80 transition-none"
            style={{ color: project.isFavourite ? 'var(--color-star)' : 'var(--color-star-off)' }}
          >
            <StarIcon size={14} filled={project.isFavourite} />
          </button>
          <button
            onClick={() => setProjectInfoPanelOpen(false)}
            title="Close panel"
            aria-label="Close"
            className="flex-shrink-0 text-gray-400 hover:text-gray-100 flex items-center justify-center w-5 h-5"
          >
            <XIcon size={14} />
          </button>
        </div>
        <InlineTextField
          value={project.name}
          onSave={(v) => save({ name: v })}
          placeholder="Project name"
          textClass="text-sm font-semibold text-gray-100"
          required
        />
      </div>

      {/* Scrollable content */}
      <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable] px-4 py-3 flex flex-col gap-4">

        {/* Color */}
        <Section label="Color">
          <ColorPicker
            value={project.color}
            onChange={(c) => save({ color: c })}
          />
        </Section>

        {/* Group */}
        <Section label="Group">
          <GroupField
            value={project.groupName}
            onSave={(v) => save({ groupName: v })}
            suggestions={groupNames}
          />
        </Section>

        {/* Labels */}
        <Section label="Labels">
          {tagsEditing ? (
            <div onBlur={handleTagsBlur} tabIndex={-1} className="focus:outline-none">
              <ProjectTagInput
                value={draftTags}
                onChange={setDraftTags}
                allTags={allProjectTagNames}
              />
            </div>
          ) : (
            <div
              onClick={activateTags}
              title="Click to edit labels"
              className="flex flex-wrap gap-1 min-h-[26px] px-2 py-1 -mx-2 cursor-text rounded-sm hover:bg-white/5 transition-none"
            >
              {projectTags.length > 0 ? (
                projectTags.map((t) => (
                  <TagChip
                    key={t}
                    name={t}
                    onRemove={() => saveProjectTags(projectTags.filter((x) => x !== t))}
                  />
                ))
              ) : (
                <span className="text-gray-400 italic text-xs">Add labels…</span>
              )}
            </div>
          )}
        </Section>

        {/* Description */}
        <Section label="Description">
          <InlineTextArea
            value={project.description}
            onSave={(v) => save({ description: v })}
            placeholder="Add description…"
          />
        </Section>

        {/* Stats */}
        <Section label="Resources">
          <div className="flex flex-col gap-0.5">
            <p className="text-xs text-gray-300">{stats.total} total</p>
            {stats.total > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {stats.byType.map(({ typeId, count, name }) => (
                  <span key={typeId} className="text-micro text-gray-500">
                    {count} {name}{count !== 1 ? 's' : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        </Section>

      </div>
    </div>
  )
}
