import React, { useMemo } from 'react'
import { useUIStore } from '../../store/uiStore'
import type { Resource, ResourceTypeDefinition } from '../../types'
import type { TypeResources, TypeFilter } from '../../hooks/useTypeResources'
import { usePreservedScroll } from '../../hooks/usePreservedPageState'

interface Props {
  selectedTypeId: string | null
  selectedType: ResourceTypeDefinition | null
  typeStats: TypeResources | null
  searchTerms: string[]
  filter: TypeFilter | null
  onClearFilter: () => void
}

export function TypeResourcesPane({
  selectedTypeId,
  selectedType,
  typeStats,
  searchTerms,
  filter,
  onClearFilter,
}: Props) {
  const setActivePage = useUIStore((s) => s.setActivePage)
  const selectResource = useUIStore((s) => s.selectResource)
  const setAnimationTarget = useUIStore((s) => s.setAnimationTarget)
  const setPendingGroupViewCmd = useUIStore((s) => s.setPendingGroupViewCmd)

  const projectMap = useMemo(
    () => (typeStats ? new Map(typeStats.projects.map((p) => [p.id, p])) : new Map<string, (typeof typeStats)['projects'][number]>()),
    [typeStats],
  )

  const sorted = useMemo(() => {
    if (!typeStats) return []
    return [...typeStats.resources].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
      const aAcc = a.lastAccessedAt ?? 0
      const bAcc = b.lastAccessedAt ?? 0
      if (aAcc !== bAcc) return bAcc - aAcc
      return a.name.localeCompare(b.name)
    })
  }, [typeStats])

  const scroll = usePreservedScroll<HTMLDivElement>('types:resourcesScroll', sorted.length > 0)

  const filtered = useMemo(() => {
    let items = sorted

    if (filter) {
      if (filter.kind === 'project') {
        items = items.filter((r) => r.projectId === filter.id)
      } else {
        items = items.filter((r) => {
          const project = projectMap.get(r.projectId)
          return project?.groupName === filter.name
        })
      }
    }

    if (searchTerms.length > 0) {
      items = items.filter((r) =>
        searchTerms.every((term) => r.name.toLowerCase().includes(term)),
      )
    }

    return items
  }, [sorted, filter, searchTerms, projectMap])

  function openResource(resource: Resource) {
    setPendingGroupViewCmd({ action: 'reveal-for-resource', id: resource.projectId })
    setActivePage({ type: 'project', projectId: resource.projectId })
    selectResource(resource.id)
    setAnimationTarget({ resourceId: resource.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
  }

  if (!selectedTypeId) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">Select a type to see its resources.</p>
      </div>
    )
  }

  if (!typeStats) {
    return <p className="text-xs text-gray-600 px-4 py-4">Loading…</p>
  }

  if (sorted.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">No resources of this type.</p>
      </div>
    )
  }

  const filterColor = filter ? (filter.kind === 'project' ? filter.color : 'var(--c-group)') : null

  return (
    <div ref={scroll.ref} onScroll={scroll.onScroll} className="flex flex-col overflow-y-auto [scrollbar-gutter:stable]">
      {/* Filter chip */}
      {filter && filterColor && (
        <div className="px-3 py-1.5 border-b border-gray-700/50 flex-shrink-0 flex items-center gap-2">
          <span className="text-[10px] text-gray-500 flex-shrink-0">Filtered by:</span>
          <span
            className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5"
            style={{
              color: `color-mix(in srgb, ${filterColor} var(--chip-text-mix, 30%), var(--clr-text-primary))`,
              backgroundColor: `color-mix(in srgb, ${filterColor} 10%, transparent)`,
              border: `1px solid color-mix(in srgb, ${filterColor} 33%, transparent)`,
              borderRadius: 4,
            }}
          >
            <span className="truncate max-w-[120px]">{filter.name}</span>
            <button
              onClick={onClearFilter}
              className="flex-shrink-0 hover:opacity-70 transition-opacity leading-none ml-0.5"
              title="Clear filter (Escape)"
              aria-label="Clear filter"
            >
              ×
            </button>
          </span>
        </div>
      )}

      {/* Count header */}
      <div className="px-4 py-2 border-b border-gray-700/50 flex-shrink-0">
        <span className="text-xs text-gray-500">
          {filtered.length} {filtered.length === 1 ? 'resource' : 'resources'}
          {filtered.length !== sorted.length && (
            <span className="text-gray-600 ml-1">of {sorted.length}</span>
          )}
          <span className="text-gray-600 ml-1">· double-click to open</span>
        </span>
      </div>

      {filtered.length === 0 && (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-xs text-gray-500 italic">No resources match.</p>
        </div>
      )}

      {filtered.map((resource) => {
        const project = projectMap.get(resource.projectId)
        const projectName = project?.name ?? '—'
        const projectColor = project?.color
        const groupName = project?.groupName || null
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
                background: selectedType ? selectedType.color + '28' : 'color-mix(in srgb, var(--clr-bg-elevated) 40%, transparent)',
                color: selectedType ? `color-mix(in srgb, ${selectedType.color} var(--chip-text-mix, 30%), var(--clr-text-primary))` : 'var(--clr-text-micro)',
              }}
              title={selectedType?.name}
            >
              {selectedType?.abbreviation ?? '·'}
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
