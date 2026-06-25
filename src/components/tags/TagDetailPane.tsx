import React, { useState, useMemo } from 'react'
import { CountBadge } from '../common/CountBadge'
import { CollapsePanel } from '../common/CollapsePanel'
import { SectionCard } from '../common/SectionCard'
import { ChevronIcon, EyeIcon } from '../common/Icon'
import { useUIStore } from '../../store/uiStore'
import { useProjectStore } from '../../store/projectStore'
import { usePreservedState } from '../../hooks/usePreservedPageState'
import { DEFAULT_PROJECT_COLOR } from '../../utils/colors'
import type {
  TagWithCountAndCategory,
  TagCategory,
  TagStats,
  MultiResourceTagStats,
  ProjectTagEntry,
  ProjectTagStats,
  ProjectTagCategory,
  ProjectTagNestedTags,
  GroupTagEntry,
  GroupTagStats,
  GroupTagCategory,
  GroupTagNestedTags,
  TagScope,
  ResourceTypeDefinition,
  WatchFolder,
  TypeFilter,
} from '../../types'

interface Props {
  scope: TagScope | null
  tagName: string | null
  // resource scope
  resourceTag?: TagWithCountAndCategory | null
  resourceCategories?: TagCategory[]
  resourceStats?: TagStats | null
  resourceTagMultiSelection?: TagWithCountAndCategory[]
  multiResourceTagStats?: MultiResourceTagStats | null
  onDeselectResourceTag?: (tagId: string) => void
  // project scope
  projectTag?: ProjectTagEntry | null
  projectCategories?: ProjectTagCategory[]
  projectStats?: ProjectTagStats | null
  projectTagNestedTags?: ProjectTagNestedTags[] | null
  // group scope
  groupTag?: GroupTagEntry | null
  groupCategories?: GroupTagCategory[]
  groupStats?: GroupTagStats | null
  groupTagNestedTags?: GroupTagNestedTags[] | null
  // navigation
  onNavigateToTag?: (scope: TagScope, key: string) => void
  // resource-tag pane-3 filter
  resourceTagFilter?: TypeFilter | null
  onResourceTagFilterChange?: (filter: TypeFilter | null) => void
}

export function TagDetailPane({
  scope,
  tagName,
  resourceTag,
  resourceCategories = [],
  resourceStats,
  resourceTagMultiSelection = [],
  multiResourceTagStats,
  onDeselectResourceTag,
  projectTag,
  projectCategories = [],
  projectStats,
  projectTagNestedTags,
  groupTag,
  groupCategories = [],
  groupStats,
  groupTagNestedTags,
  onNavigateToTag,
  resourceTagFilter,
  onResourceTagFilterChange,
}: Props) {
  const [collapsed, setCollapsed] = usePreservedState<Set<string>>(
    'allTags:detailCollapsed',
    () => new Set(['types', 'watchers-global', 'watchers-ext', 'projects', 'resources', 'groups', 'direct-projects', 'direct-groups', 'co-occurring']),
  )

  function toggle(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (!scope || !tagName) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-xs text-gray-500 italic">Select a tag to see details.</p>
      </div>
    )
  }

  if (scope === 'resource') {
    return (
      <ResourceTagDetail
        tag={resourceTag ?? null}
        categories={resourceCategories}
        stats={resourceStats ?? null}
        collapsed={collapsed}
        onToggle={toggle}
        multiSelection={resourceTagMultiSelection}
        multiStats={multiResourceTagStats ?? null}
        onDeselect={onDeselectResourceTag ?? (() => {})}
        onNavigateToTag={onNavigateToTag}
        filter={resourceTagFilter ?? null}
        onFilterChange={onResourceTagFilterChange}
      />
    )
  }

  if (scope === 'project') {
    return (
      <ProjectTagDetail
        tag={projectTag ?? null}
        categories={projectCategories}
        stats={projectStats ?? null}
        nestedTags={projectTagNestedTags ?? null}
        collapsed={collapsed}
        onToggle={toggle}
        onNavigateToTag={onNavigateToTag}
      />
    )
  }

  return (
    <GroupTagDetail
      tag={groupTag ?? null}
      categories={groupCategories}
      stats={groupStats ?? null}
      nestedTags={groupTagNestedTags ?? null}
      collapsed={collapsed}
      onToggle={toggle}
      onNavigateToTag={onNavigateToTag}
    />
  )
}

// ---------------------------------------------------------------------------
// Resource tag detail
// ---------------------------------------------------------------------------

function ResourceTagDetail({
  tag,
  categories,
  stats,
  collapsed,
  onToggle,
  multiSelection,
  multiStats,
  onDeselect,
  onNavigateToTag,
  filter,
  onFilterChange,
}: {
  tag: TagWithCountAndCategory | null
  categories: TagCategory[]
  stats: TagStats | null
  collapsed: Set<string>
  onToggle: (key: string) => void
  multiSelection: TagWithCountAndCategory[]
  multiStats: MultiResourceTagStats | null
  onDeselect: (tagId: string) => void
  onNavigateToTag?: (scope: TagScope, key: string) => void
  filter?: TypeFilter | null
  onFilterChange?: (filter: TypeFilter | null) => void
}) {
  const setActivePage = useUIStore((s) => s.setActivePage)
  const setActiveGroupId = useUIStore((s) => s.setActiveGroupId)
  const setPendingGroupViewCmd = useUIStore((s) => s.setPendingGroupViewCmd)
  const setEditingType = useUIStore((s) => s.setEditingType)
  const setPendingWatcherFolderId = useUIStore((s) => s.setPendingWatcherFolderId)
  const allProjects = useProjectStore((s) => s.projects)
  const projectColorMap = useMemo(() => new Map(allProjects.map((p) => [p.id, p.color])), [allProjects])

  if (!tag) return null
  const isMultiSelect = multiSelection.length > 1
  const category = categories.find((c) => c.id === tag.categoryId)

  const activeProjects = isMultiSelect ? (multiStats?.projects ?? []) : (stats?.projects ?? [])
  const activeGroups = isMultiSelect ? (multiStats?.groups ?? []) : (stats?.groups ?? [])

  const header = isMultiSelect ? (
    <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-gray-700/50">
      {multiSelection.map((t) => (
        <span
          key={t.id}
          className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 bg-blue-900/30 border border-blue-700/40"
          style={{ borderRadius: 'var(--border-radius-sm)', maxWidth: '18ch' }}
        >
          <span className="text-xs font-mono text-blue-300 truncate" style={{ minWidth: '2ch' }} title={`#${t.name}`}>
            #{t.name}
          </span>
          <button
            onClick={() => onDeselect(t.id)}
            className="flex-shrink-0 text-blue-500 hover:text-blue-200 transition-colors leading-none px-0.5"
            title={`Remove #${t.name}`}
            aria-label={`Remove #${t.name}`}
          >×</button>
        </span>
      ))}
    </div>
  ) : (
    <div className="flex items-center gap-2 pb-3 border-b border-gray-700/50">
      <div className="flex-1 min-w-0 flex items-baseline gap-2 flex-wrap">
        <span className="text-sm font-mono text-blue-400 truncate" style={{ minWidth: '3ch' }} title={`#${tag.name}`}>
          #{tag.name}
        </span>
        <span
          className="flex-shrink-0"
          style={{ fontSize: 11, fontWeight: 600, color: 'color-mix(in srgb, var(--c-resource) var(--chip-text-mix, 30%), var(--clr-text-primary))', background: 'color-mix(in srgb, var(--c-resource) 14%, transparent)', borderRadius: 6, padding: '3px 9px' }}
          title={category?.name ?? 'Resource'}
        >{category?.name ?? 'Resource'}</span>
      </div>
      {stats && <CountBadge count={stats.usageCount} variant="muted" />}
    </div>
  )

  return (
    <div className="px-4 py-4 flex flex-col gap-4 overflow-y-auto [scrollbar-gutter:stable]">
      {header}

      {!stats ? (
        <p className="text-xs text-gray-600">Loading…</p>
      ) : (
        <>
          {!isMultiSelect && stats.coOccurring.length > 0 && (
            <SectionCard flush>
              <DetailRow
                label="Also appears with"
                count={stats.coOccurring.length}
                isOpen={!collapsed.has('co-occurring')}
                onToggle={() => onToggle('co-occurring')}
                tip="Other tags that show up on the same resources as this one."
                inGroup
              >
                <div className="flex flex-wrap gap-1.5 px-2 py-2">
                  {stats.coOccurring.map((t) => (
                    <TagNavChip
                      key={t.id}
                      name={t.name}
                      color="var(--c-resource)"
                      onActivate={() => onNavigateToTag?.('resource', t.id)}
                    />
                  ))}
                </div>
              </DetailRow>
            </SectionCard>
          )}

          {!isMultiSelect && (
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Auto-applied by</span>
                <InfoTip text="Rules that attach this tag automatically — by resource type or by a watcher." />
              </div>
              <SectionCard flush divided>
                <DetailRow label="Resource types" count={stats.autoApply.resourceTypes.length} isOpen={!collapsed.has('types')} onToggle={() => onToggle('types')} inGroup>
                  <div className="flex flex-col gap-1 px-2 py-1.5">
                    {stats.autoApply.resourceTypes.map((t) => (
                      <ResourceTypeCard key={t.id} typeDef={t} onOpen={() => setEditingType(t.id)} />
                    ))}
                  </div>
                </DetailRow>
                <DetailRow label="Watchers · global" count={stats.autoApply.watchersGlobal.length} isOpen={!collapsed.has('watchers-global')} onToggle={() => onToggle('watchers-global')} inGroup>
                  <div className="flex flex-col gap-1 px-2 py-1.5">
                    {stats.autoApply.watchersGlobal.map((w) => (
                      <WatcherCard key={w.id} folder={w} onOpen={() => { setPendingWatcherFolderId(w.id); setActivePage('watcher') }} />
                    ))}
                  </div>
                </DetailRow>
                <DetailRow label="Watchers · by extension" count={stats.autoApply.watchersByExtension.length} isOpen={!collapsed.has('watchers-ext')} onToggle={() => onToggle('watchers-ext')} inGroup>
                  <div className="flex flex-col gap-1 px-2 py-1.5">
                    {stats.autoApply.watchersByExtension.map((e) => (
                      <WatcherExtCard key={`${e.folder.id}:${e.extension}`} folder={e.folder} extension={e.extension} onOpen={() => { setPendingWatcherFolderId(e.folder.id); setActivePage('watcher') }} />
                    ))}
                  </div>
                </DetailRow>
              </SectionCard>
            </div>
          )}

          <div>
            <div className="flex items-center gap-1.5 mb-1.5">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                {isMultiSelect ? 'Used in (all selected tags)' : 'Used in'}
              </span>
              <InfoTip text="Projects and groups where resources with this tag live." />
            </div>
            {isMultiSelect && !multiStats ? (
              <p className="text-xs text-gray-600 px-2 py-1">Loading…</p>
            ) : (
              <SectionCard flush divided>
                <DetailRow
                  label="Projects"
                  count={activeProjects.length}
                  isOpen={!collapsed.has('projects')}
                  onToggle={() => onToggle('projects')}
                  inGroup
                >
                  <div className="flex flex-col gap-1 px-2 py-1.5">
                    {activeProjects.map((p) => (
                      <MiniProjectCard
                        key={p.id}
                        name={p.name}
                        color={projectColorMap.get(p.id) ?? 'var(--clr-project-default)'}
                        isSelected={filter?.kind === 'project' && filter.id === p.id}
                        onClick={() =>
                          onFilterChange?.(
                            filter?.kind === 'project' && filter.id === p.id
                              ? null
                              : { kind: 'project', id: p.id, name: p.name, color: projectColorMap.get(p.id) ?? DEFAULT_PROJECT_COLOR },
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
                  count={activeGroups.length}
                  isOpen={!collapsed.has('groups')}
                  onToggle={() => onToggle('groups')}
                  inGroup
                >
                  <div className="flex flex-col gap-1 px-2 py-1.5">
                    {activeGroups.map((g) => (
                      <MiniGroupCard
                        key={g.id}
                        name={g.name}
                        isSelected={filter?.kind === 'group' && filter.id === g.id}
                        onClick={() =>
                          onFilterChange?.(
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
            )}
          </div>

        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Project tag detail
// ---------------------------------------------------------------------------

function ProjectTagDetail({
  tag,
  categories,
  stats,
  nestedTags,
  collapsed,
  onToggle,
  onNavigateToTag,
}: {
  tag: ProjectTagEntry | null
  categories: ProjectTagCategory[]
  stats: ProjectTagStats | null
  nestedTags: ProjectTagNestedTags[] | null
  collapsed: Set<string>
  onToggle: (key: string) => void
  onNavigateToTag?: (scope: TagScope, key: string) => void
}) {
  const [openNested, setOpenNested] = useState<Set<string>>(new Set())
  function toggleNested(key: string) {
    setOpenNested((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (!tag) return null
  const category = categories.find((c) => c.id === tag.categoryId)

  return (
    <div className="px-4 py-4 flex flex-col gap-4 overflow-y-auto [scrollbar-gutter:stable]">
      <div className="flex items-center gap-2 pb-3 border-b border-gray-700/50">
        <div className="flex-1 min-w-0 flex items-baseline gap-2 flex-wrap">
          <span className="text-sm font-mono text-emerald-400 truncate" style={{ minWidth: '3ch' }} title={`#${tag.name}`}>
            #{tag.name}
          </span>
          {category ? (
            <span
              className="flex-shrink-0"
              style={{ fontSize: 11, fontWeight: 600, color: 'color-mix(in srgb, var(--c-project) var(--chip-text-mix, 30%), var(--clr-text-primary))', background: 'color-mix(in srgb, var(--c-project) 14%, transparent)', borderRadius: 6, padding: '3px 9px' }}
              title={category.name}
            >{category.name}</span>
          ) : (
            <span
              className="flex-shrink-0"
              style={{ fontSize: 11, fontWeight: 600, color: 'color-mix(in srgb, var(--c-project) var(--chip-text-mix, 30%), var(--clr-text-primary))', background: 'color-mix(in srgb, var(--c-project) 14%, transparent)', borderRadius: 6, padding: '3px 9px' }}
            >Project</span>
          )}
        </div>
        {stats && <CountBadge count={stats.usageCount} variant="muted" />}
      </div>

      {!stats ? (
        <p className="text-xs text-gray-600">Loading…</p>
      ) : (
        <>
          {stats.coOccurring.length > 0 && (
            <SectionCard flush>
              <DetailRow
                label="Also appears with"
                count={stats.coOccurring.length}
                isOpen={!collapsed.has('co-occurring')}
                onToggle={() => onToggle('co-occurring')}
                tip="Other tags that show up on the same projects as this one."
                inGroup
              >
                <div className="flex flex-wrap gap-1.5 px-2 py-2">
                  {stats.coOccurring.map((t) => (
                    <TagNavChip
                      key={t.name}
                      name={t.name}
                      color="var(--c-project)"
                      onActivate={() => onNavigateToTag?.('project', t.name)}
                    />
                  ))}
                </div>
              </DetailRow>
            </SectionCard>
          )}

          {nestedTags && nestedTags.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Resource tags in projects</span>
                <InfoTip text="Resource tags used within each project that has this project tag. Click a tag to jump to it." />
              </div>
              <SectionCard flush divided>
                {nestedTags.map((item) => (
                  <DetailRow
                    key={item.projectId}
                    label={item.projectName}
                    count={item.resourceTags.length}
                    isOpen={openNested.has(item.projectId)}
                    onToggle={() => toggleNested(item.projectId)}
                    inGroup
                  >
                    {item.resourceTags.length === 0 ? (
                      <p className="text-xs text-gray-600 py-1 px-2 italic">No resource tags.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 px-2 py-2">
                        {item.resourceTags.map((rt) => (
                          <TagNavChip
                            key={rt.id}
                            name={rt.name}
                            color="var(--c-resource)"
                            onActivate={() => onNavigateToTag?.('resource', rt.id)}
                          />
                        ))}
                      </div>
                    )}
                  </DetailRow>
                ))}
              </SectionCard>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Group tag detail
// ---------------------------------------------------------------------------

function GroupTagDetail({
  tag,
  categories,
  stats,
  nestedTags,
  collapsed,
  onToggle,
  onNavigateToTag,
}: {
  tag: GroupTagEntry | null
  categories: GroupTagCategory[]
  stats: GroupTagStats | null
  nestedTags: GroupTagNestedTags[] | null
  collapsed: Set<string>
  onToggle: (key: string) => void
  onNavigateToTag?: (scope: TagScope, key: string) => void
}) {
  const [openNested, setOpenNested] = useState<Set<string>>(new Set())
  function toggleNested(key: string) {
    setOpenNested((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (!tag) return null
  const category = categories.find((c) => c.id === tag.categoryId)

  return (
    <div className="px-4 py-4 flex flex-col gap-4 overflow-y-auto [scrollbar-gutter:stable]">
      <div className="flex items-center gap-2 pb-3 border-b border-gray-700/50">
        <div className="flex-1 min-w-0 flex items-baseline gap-2 flex-wrap">
          <span className="text-sm font-mono text-violet-400 truncate" style={{ minWidth: '3ch' }} title={`#${tag.name}`}>
            #{tag.name}
          </span>
          {category ? (
            <span
              className="flex-shrink-0"
              style={{ fontSize: 11, fontWeight: 600, color: 'color-mix(in srgb, var(--c-group) var(--chip-text-mix, 30%), var(--clr-text-primary))', background: 'color-mix(in srgb, var(--c-group) 14%, transparent)', borderRadius: 6, padding: '3px 9px' }}
              title={category.name}
            >{category.name}</span>
          ) : (
            <span
              className="flex-shrink-0"
              style={{ fontSize: 11, fontWeight: 600, color: 'color-mix(in srgb, var(--c-group) var(--chip-text-mix, 30%), var(--clr-text-primary))', background: 'color-mix(in srgb, var(--c-group) 14%, transparent)', borderRadius: 6, padding: '3px 9px' }}
            >Group</span>
          )}
        </div>
        {stats && <CountBadge count={stats.usageCount} variant="muted" />}
      </div>

      {!stats ? (
        <p className="text-xs text-gray-600">Loading…</p>
      ) : (
        <>
          {stats.coOccurring.length > 0 && (
            <SectionCard flush>
              <DetailRow
                label="Also appears with"
                count={stats.coOccurring.length}
                isOpen={!collapsed.has('co-occurring')}
                onToggle={() => onToggle('co-occurring')}
                tip="Other tags that show up on the same groups as this one."
                inGroup
              >
                <div className="flex flex-wrap gap-1.5 px-2 py-2">
                  {stats.coOccurring.map((t) => (
                    <TagNavChip
                      key={t.name}
                      name={t.name}
                      color="var(--c-group)"
                      onActivate={() => onNavigateToTag?.('group', t.name)}
                    />
                  ))}
                </div>
              </DetailRow>
            </SectionCard>
          )}

          {nestedTags && nestedTags.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Tags in groups</span>
                <InfoTip text="Resource and project tags used within each group that has this group tag. Click a tag to jump to it." />
              </div>
              <SectionCard flush divided>
                {nestedTags.map((item) => (
                  <DetailRow
                    key={item.groupId}
                    label={item.groupName}
                    count={item.resourceTags.length + item.projectTags.length}
                    isOpen={openNested.has(item.groupId)}
                    onToggle={() => toggleNested(item.groupId)}
                    inGroup
                  >
                    <div className="px-2 py-2 flex flex-col gap-2">
                      {item.resourceTags.length > 0 && (
                        <div>
                          <span className="text-[10px] text-gray-600 uppercase tracking-wide block mb-1">Resource tags</span>
                          <div className="flex flex-wrap gap-1.5">
                            {item.resourceTags.map((rt) => (
                              <TagNavChip
                                key={rt.id}
                                name={rt.name}
                                color="var(--c-resource)"
                                onActivate={() => onNavigateToTag?.('resource', rt.id)}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                      {item.projectTags.length > 0 && (
                        <div>
                          <span className="text-[10px] text-gray-600 uppercase tracking-wide block mb-1">Project tags</span>
                          <div className="flex flex-wrap gap-1.5">
                            {item.projectTags.map((pt) => (
                              <TagNavChip
                                key={pt.name}
                                name={pt.name}
                                color="var(--c-project)"
                                onActivate={() => onNavigateToTag?.('project', pt.name)}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                      {item.resourceTags.length === 0 && item.projectTags.length === 0 && (
                        <p className="text-xs text-gray-600 italic">No tags in this group.</p>
                      )}
                    </div>
                  </DetailRow>
                ))}
              </SectionCard>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shared sub-components
// ---------------------------------------------------------------------------

export function DetailRow({
  label,
  count,
  isOpen,
  onToggle,
  children,
  inGroup = false,
  tip,
}: {
  label: string
  count: number
  isOpen: boolean
  onToggle: () => void
  children: React.ReactNode
  inGroup?: boolean
  tip?: string
}) {
  return (
    <div className={inGroup ? '' : 'mb-0.5'}>
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-2 px-2 py-1.5 text-left hover:bg-gray-700/20 transition-colors overflow-hidden"
        style={{ borderRadius: inGroup ? 0 : 'var(--border-radius-sm)' }}
      >
        <ChevronIcon size={10} direction={isOpen ? 'down' : 'right'} />
        <span className="flex-1 text-xs text-gray-300 truncate" style={{ minWidth: '3ch' }} title={label}>
          {label}
        </span>
        {tip && <InfoTip text={tip} />}
        <CountBadge count={count} variant="muted" />
      </button>
      <CollapsePanel open={isOpen}>
        <div className="flex flex-col pl-5 pb-1">
          {count === 0 ? (
            <p className="text-xs text-gray-600 py-1 px-2 italic">None</p>
          ) : (
            children
          )}
        </div>
      </CollapsePanel>
    </div>
  )
}

function ItemRow({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <div
      className="py-1 px-2 text-xs text-gray-400 border-l border-gray-700/40 truncate"
      title={title}
      style={{ minWidth: '3ch' }}
    >
      {children}
    </div>
  )
}

function ResourceTypeCard({ typeDef, onOpen }: { typeDef: ResourceTypeDefinition; onOpen?: () => void }) {
  return (
    <div
      tabIndex={onOpen ? 0 : undefined}
      onDoubleClick={onOpen}
      onKeyDown={onOpen ? (e) => { if (e.key === 'Enter') onOpen() } : undefined}
      className={`select-none flex items-center gap-2.5 px-2.5 py-1.5 border border-gray-700/50 transition-colors${onOpen ? ' hover:border-gray-600/70 hover:bg-gray-700/20 cursor-default focus-visible:ring-1 focus-visible:ring-blue-500/50 focus-visible:outline-none' : ''}`}
      style={{ borderRadius: 'var(--border-radius-md)' }}
      title={onOpen ? `${typeDef.name} — double-click to edit` : typeDef.name}
    >
      <span
        className="flex-shrink-0 w-6 h-6 rounded flex items-center justify-center text-[9px] font-bold"
        style={{
          background: typeDef.color + '28',
          color: typeDef.color,
          border: `1px solid ${typeDef.color}55`,
        }}
      >{typeDef.abbreviation}</span>
      <span className="text-xs text-gray-200 truncate flex-1" style={{ minWidth: '3ch' }}>{typeDef.name}</span>
    </div>
  )
}

function WatcherCard({ folder, onOpen }: { folder: WatchFolder; onOpen?: () => void }) {
  return (
    <div
      tabIndex={onOpen ? 0 : undefined}
      onDoubleClick={onOpen}
      onKeyDown={onOpen ? (e) => { if (e.key === 'Enter') onOpen() } : undefined}
      className={`select-none flex items-center gap-2.5 px-2.5 py-1.5 border border-gray-700/50 transition-colors${onOpen ? ' hover:border-gray-600/70 hover:bg-gray-700/20 cursor-default focus-visible:ring-1 focus-visible:ring-blue-500/50 focus-visible:outline-none' : ''}`}
      style={{ borderRadius: 'var(--border-radius-md)' }}
      title={onOpen ? `${folder.label} — double-click to open in Watcher` : folder.path}
    >
      <EyeIcon size={11} color="var(--clr-text-muted)" />
      <span className="text-xs text-gray-200 truncate flex-1" style={{ minWidth: '3ch' }}>{folder.label}</span>
    </div>
  )
}

function WatcherExtCard({ folder, extension, onOpen }: { folder: WatchFolder; extension: string; onOpen?: () => void }) {
  return (
    <div
      tabIndex={onOpen ? 0 : undefined}
      onDoubleClick={onOpen}
      onKeyDown={onOpen ? (e) => { if (e.key === 'Enter') onOpen() } : undefined}
      className={`select-none flex items-center gap-2.5 px-2.5 py-1.5 border border-gray-700/50 transition-colors${onOpen ? ' hover:border-gray-600/70 hover:bg-gray-700/20 cursor-default focus-visible:ring-1 focus-visible:ring-blue-500/50 focus-visible:outline-none' : ''}`}
      style={{ borderRadius: 'var(--border-radius-md)' }}
      title={onOpen ? `${folder.label} (.${extension}) — double-click to open in Watcher` : folder.path}
    >
      <span
        className="flex-shrink-0 font-mono text-[9px] font-bold px-1.5 py-0.5"
        style={{
          background: 'color-mix(in srgb, var(--clr-accent-info) 10%, transparent)',
          color: 'color-mix(in srgb, var(--clr-accent-info) var(--chip-text-mix, 30%), var(--clr-text-primary))',
          border: '1px solid color-mix(in srgb, var(--clr-accent-info) 25%, transparent)',
          borderRadius: 3,
        }}
      >.{extension}</span>
      <EyeIcon size={11} color="var(--clr-text-muted)" />
      <span className="text-xs text-gray-200 truncate flex-1" style={{ minWidth: '3ch' }}>{folder.label}</span>
    </div>
  )
}

export function MiniProjectCard({ name, color, onOpen, onClick, isSelected }: { name: string; color: string; onOpen: () => void; onClick?: () => void; isSelected?: boolean }) {
  return (
    <div
      tabIndex={0}
      onClick={onClick}
      onDoubleClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen() }}
      className={`select-none flex items-center gap-2 px-2.5 py-1.5 border transition-colors cursor-default focus-visible:ring-1 focus-visible:ring-blue-500/50 focus-visible:outline-none${isSelected ? '' : ' border-gray-700/50 hover:border-gray-600/70 hover:bg-gray-700/20'}`}
      style={{
        borderRadius: 'var(--border-radius-md)',
        ...(isSelected ? { borderColor: `${color}80`, backgroundColor: `${color}1A` } : {}),
      }}
      title={`${name} — double-click to open`}
    >
      <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
      <span className="text-xs text-gray-200 truncate flex-1" style={{ minWidth: '3ch' }}>{name}</span>
    </div>
  )
}

export function MiniGroupCard({ name, onOpen, onClick, isSelected }: { name: string; onOpen: () => void; onClick?: () => void; isSelected?: boolean }) {
  return (
    <div
      tabIndex={0}
      onClick={onClick}
      onDoubleClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen() }}
      className={`select-none flex items-center gap-2 px-2.5 py-1.5 border transition-colors cursor-default focus-visible:ring-1 focus-visible:ring-violet-500/50 focus-visible:outline-none${isSelected ? ' border-violet-500/50 bg-violet-900/20' : ' border-gray-700/50 hover:border-violet-500/40 hover:bg-violet-900/10'}`}
      style={{ borderRadius: 'var(--border-radius-md)' }}
      title={`${name} — double-click to open`}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true" className="flex-shrink-0">
        <rect x="0.5" y="0.5" width="3.5" height="3.5" rx="0.8" style={{ fill: 'color-mix(in srgb, var(--c-group) 65%, transparent)' }} />
        <rect x="6" y="0.5" width="3.5" height="3.5" rx="0.8" style={{ fill: 'color-mix(in srgb, var(--c-group) 45%, transparent)' }} />
        <rect x="0.5" y="6" width="3.5" height="3.5" rx="0.8" style={{ fill: 'color-mix(in srgb, var(--c-group) 45%, transparent)' }} />
        <rect x="6" y="6" width="3.5" height="3.5" rx="0.8" style={{ fill: 'color-mix(in srgb, var(--c-group) 30%, transparent)' }} />
      </svg>
      <span className="text-xs text-gray-200 truncate flex-1" style={{ minWidth: '3ch' }}>{name}</span>
    </div>
  )
}

export function InfoTip({ text }: { text: string }) {
  return (
    <span
      tabIndex={0}
      aria-label={text}
      title={text}
      style={{
        width: 14, height: 14, borderRadius: '50%',
        display: 'inline-grid', placeItems: 'center',
        fontSize: 9, fontFamily: 'monospace',
        color: 'var(--clr-text-muted)',
        border: '1px solid var(--clr-border-faint)',
        cursor: 'help', flexShrink: 0,
        userSelect: 'none',
      }}
    >?</span>
  )
}

// Co-occurrence chip: double-click or Enter → navigateToTag
function CoChip({ name, count, accent, onActivate }: {
  name: string
  count: number
  accent: string
  onActivate: () => void
}) {
  return (
    <span
      tabIndex={0}
      role="button"
      title={`#${name} — co-occurs ${count}×`}
      className="co-chip inline-flex items-center gap-[7px]"
      style={{ '--chip-accent': accent, fontFamily: 'monospace', fontSize: '11px', background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border-faint)', borderRadius: 5, padding: '2px 7px', maxWidth: '16ch', cursor: 'pointer' } as React.CSSProperties}
      onClick={onActivate}
      onKeyDown={(e) => { if (e.key === 'Enter') onActivate() }}
    >
      <span className="truncate" style={{ minWidth: '2ch' }}>#{name}</span>
      <span style={{ fontSize: 10, color: 'var(--clr-text-micro)', background: 'color-mix(in srgb, var(--clr-text-primary) 5%, transparent)', borderRadius: 12, padding: '0 5px', flexShrink: 0 }}>{count}</span>
    </span>
  )
}

// Tag navigation chip used in nested dropdowns: double-click or Enter → navigateToTag
function TagNavChip({ name, color, onActivate }: {
  name: string
  color: string
  onActivate: () => void
}) {
  return (
    <span
      tabIndex={0}
      role="button"
      title={`#${name}`}
      className="co-chip inline-flex items-center"
      style={{ '--chip-accent': color, fontFamily: 'monospace', fontSize: '11px', color: `color-mix(in srgb, ${color} var(--chip-text-mix, 30%), var(--clr-text-primary))`, background: 'color-mix(in srgb, ' + color + ' 8%, transparent)', border: '1px solid color-mix(in srgb, ' + color + ' 25%, transparent)', borderRadius: 5, padding: '2px 7px', maxWidth: '16ch', cursor: 'pointer' } as React.CSSProperties}
      onClick={onActivate}
      onKeyDown={(e) => { if (e.key === 'Enter') onActivate() }}
    >
      <span className="truncate" style={{ minWidth: '2ch' }}>#{name}</span>
    </span>
  )
}
