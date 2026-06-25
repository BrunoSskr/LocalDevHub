import React from 'react'
import { useUIStore } from '../../store/uiStore'
import type { TypeResources, TypeFilter } from '../../hooks/useTypeResources'
import { usePreservedState } from '../../hooks/usePreservedPageState'
import { SectionCard } from '../common/SectionCard'
import { DetailRow, MiniProjectCard, MiniGroupCard, InfoTip } from '../tags/TagDetailPane'

interface Props {
  selectedTypeId: string | null
  typeStats: TypeResources | null
  filter: TypeFilter | null
  onFilterChange: (filter: TypeFilter | null) => void
}

export function TypeUsedInPane({ selectedTypeId, typeStats, filter, onFilterChange }: Props) {
  const [collapsed, setCollapsed] = usePreservedState<Set<string>>('types:usedInCollapsed', () => new Set(['projects', 'groups']))

  const setActivePage = useUIStore((s) => s.setActivePage)
  const setActiveGroupId = useUIStore((s) => s.setActiveGroupId)
  const setPendingGroupViewCmd = useUIStore((s) => s.setPendingGroupViewCmd)

  function toggle(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (!selectedTypeId) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">Select a type to see where it&apos;s used.</p>
      </div>
    )
  }

  if (!typeStats) {
    return <p className="text-xs text-gray-600 px-4 py-4">Loading…</p>
  }

  const { projects, groups } = typeStats

  return (
    <div className="px-4 py-4 flex flex-col gap-4 overflow-y-auto [scrollbar-gutter:stable]">
      <div>
        <div className="flex items-center gap-1.5 mb-1.5">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Used in</span>
          <InfoTip text="Projects and groups that have resources of this type. Click to filter pane 3; double-click to open." />
        </div>
        <SectionCard flush divided>
          <DetailRow
            label="Projects"
            count={projects.length}
            isOpen={!collapsed.has('projects')}
            onToggle={() => toggle('projects')}
            inGroup
          >
            <div className="flex flex-col gap-1 px-2 py-1.5">
              {projects.map((p) => (
                <MiniProjectCard
                  key={p.id}
                  name={p.name}
                  color={p.color}
                  isSelected={filter?.kind === 'project' && filter.id === p.id}
                  onClick={() =>
                    onFilterChange(
                      filter?.kind === 'project' && filter.id === p.id
                        ? null
                        : { kind: 'project', id: p.id, name: p.name, color: p.color },
                    )
                  }
                  onOpen={() => {
                    setPendingGroupViewCmd({ action: 'reveal-for-project', id: p.id })
                    setActivePage({ type: 'project', projectId: p.id })
                  }}
                />
              ))}
            </div>
          </DetailRow>
          <DetailRow
            label="Groups"
            count={groups.length}
            isOpen={!collapsed.has('groups')}
            onToggle={() => toggle('groups')}
            inGroup
          >
            <div className="flex flex-col gap-1 px-2 py-1.5">
              {groups.map((g) => (
                <MiniGroupCard
                  key={g.id}
                  name={g.name}
                  isSelected={filter?.kind === 'group' && filter.id === g.id}
                  onClick={() =>
                    onFilterChange(
                      filter?.kind === 'group' && filter.id === g.id
                        ? null
                        : { kind: 'group', id: g.id, name: g.name },
                    )
                  }
                  onOpen={() => {
                    setPendingGroupViewCmd({ action: 'reveal-for-group', id: g.id })
                    setActiveGroupId(g.id)
                    setActivePage('home')
                  }}
                />
              ))}
            </div>
          </DetailRow>
        </SectionCard>
      </div>
    </div>
  )
}
