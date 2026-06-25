import React, { useMemo, useState, useEffect } from 'react'
import { useUIStore } from '../../store/uiStore'
import { useProjectStore } from '../../store/projectStore'
import { ProjectCard } from '../projects/ProjectCard'
import { api } from '../../utils/ipc'
import { usePreservedScroll } from '../../hooks/usePreservedPageState'
import type { TagStats, MultiResourceTagStats, Resource, ProjectTagStats, GroupTagStats, TagScope, ResourceTypeDefinition, TypeFilter } from '../../types'

interface Props {
  scope: TagScope | null
  // resource scope — single-select
  resourceStats: TagStats | null
  selectedResourceTagId: string | null
  // resource scope — multi-select
  isMultiSelect?: boolean
  multiResourceTagStats?: MultiResourceTagStats | null
  // project scope
  projectStats: ProjectTagStats | null
  selectedProjectTagName: string | null
  // group scope
  groupStats: GroupTagStats | null
  selectedGroupTagName: string | null
  // cross-cutting
  searchTerms?: string[]
  filter?: TypeFilter | null
  onClearFilter?: () => void
}

export function ResourceResultsPane({
  scope,
  resourceStats,
  selectedResourceTagId,
  isMultiSelect = false,
  multiResourceTagStats = null,
  projectStats,
  selectedProjectTagName,
  groupStats,
  selectedGroupTagName,
  searchTerms,
  filter,
  onClearFilter,
}: Props) {
  if (!scope) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">Select a tag to see results.</p>
      </div>
    )
  }

  if (scope === 'resource') {
    return (
      <ResourceScopeResults
        stats={resourceStats}
        selectedTagId={selectedResourceTagId}
        isMultiSelect={isMultiSelect}
        multiStats={multiResourceTagStats}
        searchTerms={searchTerms}
        filter={filter}
        onClearFilter={onClearFilter}
      />
    )
  }

  if (scope === 'project') {
    return (
      <ProjectScopeResults
        stats={projectStats}
        selectedTagName={selectedProjectTagName}
      />
    )
  }

  return (
    <GroupScopeResults
      stats={groupStats}
      selectedTagName={selectedGroupTagName}
    />
  )
}

// ---------------------------------------------------------------------------
// Resource scope
// ---------------------------------------------------------------------------

function ResourceScopeResults({
  stats,
  selectedTagId,
  isMultiSelect,
  multiStats,
  searchTerms = [],
  filter,
  onClearFilter,
}: {
  stats: TagStats | null
  selectedTagId: string | null
  isMultiSelect: boolean
  multiStats: MultiResourceTagStats | null
  searchTerms?: string[]
  filter?: TypeFilter | null
  onClearFilter?: () => void
}) {
  const setActivePage = useUIStore((s) => s.setActivePage)
  const selectResource = useUIStore((s) => s.selectResource)
  const setAnimationTarget = useUIStore((s) => s.setAnimationTarget)
  const setPendingGroupViewCmd = useUIStore((s) => s.setPendingGroupViewCmd)

  const [resourceTypes, setResourceTypes] = useState<ResourceTypeDefinition[]>([])
  useEffect(() => { api.getResourceTypes().then(setResourceTypes) }, [])
  const typeMap = useMemo(() => new Map(resourceTypes.map((t) => [t.id, t])), [resourceTypes])

  const allProjects = useProjectStore((s) => s.projects)
  const projectColorMap = useMemo(() => new Map(allProjects.map((p) => [p.id, p.color])), [allProjects])
  const projectGroupMap = useMemo(() => new Map(allProjects.map((p) => [p.id, p.groupName])), [allProjects])

  const activeResources = isMultiSelect ? (multiStats?.resources ?? []) : (stats?.resources ?? [])
  const activeProjects = isMultiSelect ? (multiStats?.projects ?? []) : (stats?.projects ?? [])
  const isLoaded = isMultiSelect ? multiStats !== null : stats !== null

  const projectMap = useMemo(
    () => new Map(activeProjects.map((p) => [p.id, p.name])),
    [activeProjects],
  )

  const sorted = useMemo(() => {
    if (!isLoaded) return []
    return [...activeResources].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
      const aAcc = a.lastAccessedAt ?? 0
      const bAcc = b.lastAccessedAt ?? 0
      if (aAcc !== bAcc) return bAcc - aAcc
      return a.name.localeCompare(b.name)
    })
  }, [activeResources, isLoaded])

  const filtered = useMemo(() => {
    let items = sorted
    if (filter) {
      if (filter.kind === 'project') {
        items = items.filter((r) => r.projectId === filter.id)
      } else {
        items = items.filter((r) => projectGroupMap.get(r.projectId) === filter.name)
      }
    }
    if (searchTerms.length > 0) {
      items = items.filter((r) => searchTerms.every((term) => r.name.toLowerCase().includes(term)))
    }
    return items
  }, [sorted, filter, searchTerms, projectGroupMap])

  const scroll = usePreservedScroll<HTMLDivElement>('allTags:resourceResultsScroll', sorted.length > 0)

  function openResource(resource: Resource) {
    setPendingGroupViewCmd({ action: 'reveal-for-resource', id: resource.projectId })
    setActivePage({ type: 'project', projectId: resource.projectId })
    selectResource(resource.id)
    setAnimationTarget({ resourceId: resource.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
  }

  if (!selectedTagId) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">Select a tag to see resources.</p>
      </div>
    )
  }

  if (!isLoaded) return <p className="text-xs text-gray-600 px-4 py-4">Loading…</p>

  if (sorted.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">No resources with this tag.</p>
      </div>
    )
  }

  const filterColor = filter ? (filter.kind === 'project' ? filter.color : 'var(--c-group)') : null

  return (
    <div ref={scroll.ref} onScroll={scroll.onScroll} className="flex flex-col overflow-y-auto [scrollbar-gutter:stable]">
      {filter && filterColor && (
        <div className="px-3 py-1.5 border-b border-gray-700/50 flex-shrink-0 flex items-center gap-2">
          <span className="text-[10px] text-gray-500 flex-shrink-0">Filtered by:</span>
          <span
            className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5"
            style={{ color: `color-mix(in srgb, ${filterColor} var(--chip-text-mix, 30%), var(--clr-text-primary))`, backgroundColor: `color-mix(in srgb, ${filterColor} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${filterColor} 33%, transparent)`, borderRadius: 4 }}
          >
            <span className="truncate max-w-[120px]">{filter.name}</span>
            <button onClick={onClearFilter} className="flex-shrink-0 hover:opacity-70 transition-opacity leading-none ml-0.5" title="Clear filter (Escape)" aria-label="Clear filter">×</button>
          </span>
        </div>
      )}
      <div className="px-4 py-2 border-b border-gray-700/50 flex-shrink-0">
        <span className="text-xs text-gray-500">
          {filtered.length} {filtered.length === 1 ? 'resource' : 'resources'}
          {filtered.length !== sorted.length && <span className="text-gray-600 ml-1">of {sorted.length}</span>}
          <span className="text-gray-600 ml-1">· double-click to open</span>
        </span>
      </div>
      {filtered.length === 0 && sorted.length > 0 && (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-xs text-gray-500 italic">No resources match.</p>
        </div>
      )}
      {filtered.map((resource) => {
        const projectName = projectMap.get(resource.projectId) ?? '—'
        const projectColor = projectColorMap.get(resource.projectId)
        const groupName = projectGroupMap.get(resource.projectId) || null
        const typeDef = typeMap.get(resource.type)
        return (
          <div
            key={resource.id}
            tabIndex={0}
            onDoubleClick={() => openResource(resource)}
            onKeyDown={(e) => { if (e.key === 'Enter') openResource(resource) }}
            className="select-none flex items-center gap-2.5 px-3 py-2 border-b border-gray-700/50 last:border-b-0 hover:bg-gray-700/40 transition-colors cursor-default focus-visible:bg-blue-900/20 focus-visible:outline-none"
          >
            {/* Type badge */}
            <div
              className="flex-shrink-0 w-6 h-6 rounded flex items-center justify-center text-[9px] font-bold"
              style={{
                background: typeDef ? typeDef.color + '28' : 'color-mix(in srgb, var(--clr-bg-elevated) 40%, transparent)',
                color: typeDef ? `color-mix(in srgb, ${typeDef.color} var(--chip-text-mix, 30%), var(--clr-text-primary))` : 'var(--clr-text-micro)',
              }}
              title={typeDef?.name}
            >
              {typeDef?.abbreviation ?? '·'}
            </div>
            <div className="flex-1 min-w-0 flex flex-col gap-0.5">
              <span className="text-xs text-gray-200 truncate" style={{ minWidth: '3ch' }} title={resource.name}>
                {resource.name}
              </span>
              <div className="flex items-center gap-1 min-w-0">
                {groupName && (
                  <span
                    className="text-[10px] truncate flex-shrink-0"
                    style={{ color: 'color-mix(in srgb, var(--c-group) var(--chip-text-mix, 30%), var(--clr-text-primary))', backgroundColor: 'color-mix(in srgb, var(--c-group) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--c-group) 33%, transparent)', borderRadius: 4, padding: '0 5px', maxWidth: '40%' }}
                    title={groupName}
                  >
                    {groupName}
                  </span>
                )}
                {projectColor ? (
                  <span
                    className="text-[10px] truncate min-w-0"
                    style={{ color: `color-mix(in srgb, ${projectColor} var(--chip-text-mix, 30%), var(--clr-text-primary))`, backgroundColor: `${projectColor}1A`, border: `1px solid ${projectColor}55`, borderRadius: 4, padding: '0 5px' }}
                    title={projectName}
                  >
                    {projectName}
                  </span>
                ) : (
                  <span className="text-[10px] text-gray-500 truncate min-w-0" title={projectName}>
                    {projectName}
                  </span>
                )}
              </div>
            </div>
            {(resource.isPinned || resource.isMissing) && (
              <div className="flex items-center gap-1 flex-shrink-0 text-[10px]">
                {resource.isPinned && <span className="text-yellow-500/60" title="Pinned">●</span>}
                {resource.isMissing && <span className="text-red-500" title="File missing">⚠</span>}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Project scope
// ---------------------------------------------------------------------------

function ProjectScopeResults({
  stats,
  selectedTagName,
}: {
  stats: ProjectTagStats | null
  selectedTagName: string | null
}) {
  const setActivePage = useUIStore((s) => s.setActivePage)
  const setPendingGroupViewCmd = useUIStore((s) => s.setPendingGroupViewCmd)
  const allProjects = useProjectStore((s) => s.projects)
  const toggleFavourite = useProjectStore((s) => s.toggleProjectFavourite)

  const projectMap = useMemo(
    () => new Map(allProjects.map((p) => [p.id, p])),
    [allProjects],
  )

  if (!selectedTagName) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">Select a tag to see projects.</p>
      </div>
    )
  }

  if (!stats) return <p className="text-xs text-gray-600 px-4 py-4">Loading…</p>

  if (stats.projects.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">No projects with this tag.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col overflow-y-auto [scrollbar-gutter:stable]">
      <div className="px-4 py-2 border-b border-gray-700/50 flex-shrink-0">
        <span className="text-xs text-gray-500">
          {stats.projects.length} {stats.projects.length === 1 ? 'project' : 'projects'}
          <span className="text-gray-600 ml-1">· double-click to open</span>
        </span>
      </div>
      <div className="flex flex-col gap-2 p-3">
        {stats.projects.map((stub) => {
          const project = projectMap.get(stub.id)
          if (!project) {
            return (
              <div key={stub.id} className="px-3 py-2 text-xs text-gray-400 border border-gray-700/40 rounded">
                {stub.name}
              </div>
            )
          }
          return (
            <div
              key={project.id}
              tabIndex={0}
              onDoubleClick={() => { setPendingGroupViewCmd({ action: 'reveal-for-project', id: project.id }); setActivePage({ type: 'project', projectId: project.id }) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { setPendingGroupViewCmd({ action: 'reveal-for-project', id: project.id }); setActivePage({ type: 'project', projectId: project.id }) } }}
              className="select-none focus-visible:ring-1 focus-visible:ring-blue-500/60 rounded focus-visible:outline-none"
            >
              <ProjectCard
                project={project}
                onNavigate={() => {}}
                onToggleFavourite={(e) => { e.stopPropagation(); void toggleFavourite(project.id) }}
                onContextMenu={() => {}}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Group scope
// ---------------------------------------------------------------------------

function GroupScopeResults({
  stats,
  selectedTagName,
}: {
  stats: GroupTagStats | null
  selectedTagName: string | null
}) {
  const setActivePage = useUIStore((s) => s.setActivePage)
  const setActiveGroupId = useUIStore((s) => s.setActiveGroupId)
  const setPendingGroupViewCmd = useUIStore((s) => s.setPendingGroupViewCmd)

  if (!selectedTagName) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">Select a tag to see groups.</p>
      </div>
    )
  }

  if (!stats) return <p className="text-xs text-gray-600 px-4 py-4">Loading…</p>

  if (stats.groups.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">No groups with this tag.</p>
      </div>
    )
  }

  function openGroup(groupId: string) {
    setPendingGroupViewCmd({ action: 'reveal-for-group', id: groupId })
    setActiveGroupId(groupId)
    setActivePage('home')
  }

  return (
    <div className="flex flex-col overflow-y-auto [scrollbar-gutter:stable]">
      <div className="px-4 py-2 border-b border-gray-700/50 flex-shrink-0">
        <span className="text-xs text-gray-500">
          {stats.groups.length} {stats.groups.length === 1 ? 'group' : 'groups'}
          <span className="text-gray-600 ml-1">· double-click to open</span>
        </span>
      </div>
      <div className="flex flex-col gap-2 p-3">
        {stats.groups.map((group) => (
          <div
            key={group.id}
            tabIndex={0}
            onDoubleClick={() => openGroup(group.id)}
            onKeyDown={(e) => { if (e.key === 'Enter') openGroup(group.id) }}
            className="select-none flex items-center gap-3 px-4 py-3 border border-gray-700/50 hover:border-violet-500/40 hover:bg-violet-900/10 transition-all cursor-default focus-visible:ring-1 focus-visible:ring-violet-500/60 focus-visible:outline-none"
            style={{ borderRadius: 'var(--border-radius-lg)' }}
          >
            {/* Group icon */}
            <div
              className="flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ background: 'color-mix(in srgb, var(--c-group) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--c-group) 25%, transparent)' }}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <rect x="1" y="1" width="5" height="5" rx="1.2" style={{ fill: 'color-mix(in srgb, var(--c-group) 70%, transparent)' }} />
                <rect x="8" y="1" width="5" height="5" rx="1.2" style={{ fill: 'color-mix(in srgb, var(--c-group) 50%, transparent)' }} />
                <rect x="1" y="8" width="5" height="5" rx="1.2" style={{ fill: 'color-mix(in srgb, var(--c-group) 50%, transparent)' }} />
                <rect x="8" y="8" width="5" height="5" rx="1.2" style={{ fill: 'color-mix(in srgb, var(--c-group) 35%, transparent)' }} />
              </svg>
            </div>
            <div className="flex-1 min-w-0">
              <span className="text-sm text-gray-200 font-medium truncate block" title={group.name}>
                {group.name}
              </span>
              <span className="text-[10px] text-gray-500">Group</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
