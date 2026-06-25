import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { api } from '../utils/ipc'
import { useProjectContextMenu } from '../hooks/useProjectContextMenu'
import { useUIStore } from '../store/uiStore'
import { useSettingsStore } from '../store/settingsStore'
import { useResourceStore } from '../store/resourceStore'
import { useProjectStore } from '../store/projectStore'
import { useGroupStore } from '../store/groupStore'
import { useLabelTagStore } from '../store/labelTagStore'
import { useTypeStore } from '../store/typeStore'
import { useInvalidation } from '../utils/dataEvents'
import { ResourceCard } from '../components/resources/ResourceCard'
import { CountBadge } from '../components/common/CountBadge'
import { CollapsePanel } from '../components/common/CollapsePanel'
import { SectionHeader } from '../components/common/SectionHeader'
import { EditGroupModal } from '../components/common/GroupModals'
import { ProjectCard, ProjectChip, GroupChip } from '../components/projects/ProjectCard'
import { RESOURCE_TYPE_COLORS } from '../utils/resourceTypeColors'
import { DEFAULT_TYPE_COLOR } from '../utils/colors'
import { matchesSearchTerm, findFieldMatchReason, findAllMatchedFieldKeys } from '../utils/searchUtils'
import type { FieldMatchReason } from '../utils/searchUtils'
import { ProjectSearchBar, type ProjectSearchBarHandle, type SearchTerms } from '../components/search/ProjectSearchBar'
import { TypeBadge } from '../components/common/TypeBadge'
import { ChevronIcon } from '../components/common/Icon'
import type { Resource, Project, GroupRecord } from '../types'

function timeAgo(ts: number | null): string {
  if (!ts) return 'never'
  const diff = Date.now() - ts
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min}m ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function loadSectionCollapsed(key: string): boolean {
  return localStorage.getItem(key) === 'true'
}
function saveSectionCollapsed(key: string, v: boolean) {
  localStorage.setItem(key, String(v))
}

interface Props {
  groupId: string
}

export function GroupHome({ groupId }: Props) {
  const { deletedResourceIds, dismissedAttentionIds, selectResource, modalStack, setActivePage, setActiveGroupId, setAnimationTarget, setProjectInfoPanelOpen, setPendingGroupViewCmd } = useUIStore()
  const { resourcesByProject } = useResourceStore()
  const { projects, toggleProjectFavourite } = useProjectStore()
  const { types } = useTypeStore()
  const recentItemsCount = useSettingsStore((s) => s.settings.recentItemsCount)
  const { handleProjectContextMenu, projectMenuNode } = useProjectContextMenu()

  // Group record + tag names come from shared live stores
  const group = useGroupStore((s) => s.groups.find((g) => g.id === groupId) ?? null)
  const groupTagEntries = useLabelTagStore((s) => s.groupTags)
  const allGroupTagNames = useMemo(() => groupTagEntries.map((t) => t.name), [groupTagEntries])
  const [attentionItems, setAttentionItems] = useState<Resource[]>([])
  const [recentResources, setRecentResources] = useState<Resource[]>([])
  const [hoveredRecentId, setHoveredRecentId] = useState<string | null>(null)

  // Edit group modal state
  const [showEditModal, setShowEditModal] = useState(false)
  const [editModalName, setEditModalName] = useState('')
  const [editModalTags, setEditModalTags] = useState<string[]>([])

  // Search state
  const [searchActive, setSearchActive] = useState(false)
  const [searchInitialKey, setSearchInitialKey] = useState('')
  const [searchTerms, setSearchTerms] = useState<SearchTerms>({ phrase: [], tag: [] })
  const [debouncedTerms, setDebouncedTerms] = useState<SearchTerms>({ phrase: [], tag: [] })
  const searchBarRef = useRef<ProjectSearchBarHandle>(null)
  const searchActiveRef = useRef(false)
  searchActiveRef.current = searchActive
  const modalStackRef = useRef(modalStack)
  modalStackRef.current = modalStack

  // Collapse states
  const [favCollapsed, setFavCollapsed] = useState(() => loadSectionCollapsed(`devhub_grphome_${groupId}_favs`))
  const [attentionCollapsed, setAttentionCollapsed] = useState(() => loadSectionCollapsed(`devhub_grphome_${groupId}_attn`))
  const [recentCollapsed, setRecentCollapsed] = useState(() => loadSectionCollapsed(`devhub_grphome_${groupId}_recent`))
  const [searchProjCollapsed, setSearchProjCollapsed] = useState(false)
  const [searchResCollapsed, setSearchResCollapsed] = useState(false)
  const [collapsedAttentionProjects, setCollapsedAttentionProjects] = useState<Set<string>>(new Set())

  // 150ms debounce on search terms
  const searchTermsKey = [...searchTerms.phrase, '|', ...searchTerms.tag].join('\x00')
  useEffect(() => {
    const id = setTimeout(() => setDebouncedTerms(searchTerms), 150)
    return () => clearTimeout(id)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTermsKey])

  const refreshData = useCallback(async () => {
    const [attn, recent] = await Promise.all([
      api.getAttentionItemsByGroup(groupId),
      api.getRecentResourcesByGroup(groupId),
    ])
    setAttentionItems(attn)
    setRecentResources(recent)
  }, [groupId])

  useEffect(() => {
    refreshData()
  }, [groupId])

  // Attention/recent are aggregates over resources — refetch once per
  // resource-affecting batch (watcher imports, edits, deletes, touches)
  useInvalidation(['resource', 'project'], refreshData)

  // Keyboard listener
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (modalStackRef.current.length > 0) return
      const target = e.target as HTMLElement
      const isInputFocused = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
      if (e.key === 'Escape' && searchActiveRef.current && !isInputFocused) {
        e.preventDefault()
        handleSearchDismiss()
        return
      }
      if (e.ctrlKey && e.key === 'v' && !isInputFocused) {
        e.preventDefault()
        navigator.clipboard.readText().then((text) => {
          const trimmed = text.trim()
          if (!trimmed) return
          if (searchActiveRef.current) searchBarRef.current?.focusAndAppend(trimmed)
          else { setSearchInitialKey(trimmed); setSearchActive(true) }
        }).catch(() => {})
        return
      }
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return
      if (searchActiveRef.current) {
        if (!isInputFocused) { e.preventDefault(); searchBarRef.current?.focusAndAppend(e.key) }
        return
      }
      if (isInputFocused) return
      e.preventDefault()
      setSearchInitialKey(e.key)
      setSearchActive(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  function handleSearchDismiss() {
    setSearchActive(false)
    setSearchTerms({ phrase: [], tag: [] })
    setDebouncedTerms({ phrase: [], tag: [] })
    setSearchInitialKey('')
    setAnimationTarget(null)
  }

  function navigateToProject(pid: string) {
    setActivePage({ type: 'project', projectId: pid })
    setPendingGroupViewCmd({ action: 'reveal-for-project', id: pid })
  }

  function navigateToGroupHome() {
    if (!group) return
    setActiveGroupId(group.id)
    setActivePage('home')
    setPendingGroupViewCmd({ action: 'reveal-for-group', id: group.id })
  }

  // Projects in this group
  const groupProjects = useMemo(
    () => projects.filter((p) => !p.archived && p.groupName === (group?.name ?? '')),
    [projects, group],
  )

  const groupProjectIds = useMemo(() => new Set(groupProjects.map((p) => p.id)), [groupProjects])

  const projectMap = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p])),
    [projects],
  )

  const isFilterActive = debouncedTerms.phrase.length > 0 || debouncedTerms.tag.length > 0

  const activeTerms = useMemo(
    () => [...debouncedTerms.phrase, ...debouncedTerms.tag].map((t) => t.trim().toLowerCase()).filter(Boolean),
    [debouncedTerms],
  )

  const matchingProjects = useMemo(() => {
    if (!isFilterActive) return []
    return groupProjects.filter((p) => {
      for (const term of debouncedTerms.phrase) {
        const nameMatch = p.name.toLowerCase().includes(term)
        const tagMatch = p.projectTags.some((t) => t.toLowerCase().includes(term))
        if (!nameMatch && !tagMatch) return false
      }
      for (const term of debouncedTerms.tag) {
        if (!p.projectTags.some((t) => t.toLowerCase().includes(term))) return false
      }
      return true
    }).sort((a, b) => a.name.localeCompare(b.name))
  }, [isFilterActive, debouncedTerms, groupProjects])

  const matchingResources = useMemo(() => {
    if (!isFilterActive) return []
    const groupResources = Object.entries(resourcesByProject)
      .filter(([pid]) => groupProjectIds.has(pid))
      .flatMap(([, rs]) => rs)
      .filter((r) => !deletedResourceIds.includes(r.id))
    return groupResources.filter((r) => {
      for (const term of debouncedTerms.phrase) {
        if (!matchesSearchTerm(r, term, types)) return false
      }
      for (const term of debouncedTerms.tag) {
        if (!r.tags.some((t) => t.name.toLowerCase().includes(term))) return false
      }
      return true
    }).sort((a, b) => a.name.localeCompare(b.name))
  }, [isFilterActive, debouncedTerms, resourcesByProject, groupProjectIds, deletedResourceIds, types])

  const matchReasonMap = useMemo(() => {
    const map = new Map<string, FieldMatchReason>()
    if (activeTerms.length === 0) return map
    for (const r of matchingResources) {
      for (const term of activeTerms) {
        const reason = findFieldMatchReason(r, term, types)
        if (reason) { map.set(r.id, reason); break }
      }
    }
    return map
  }, [matchingResources, activeTerms, types])

  const matchedFieldsMap = useMemo(() => {
    const map = new Map<string, string[]>()
    if (activeTerms.length === 0) return map
    for (const r of matchingResources) {
      map.set(r.id, findAllMatchedFieldKeys(r, activeTerms, types))
    }
    return map
  }, [matchingResources, activeTerms, types])

  const attentionByProject = useMemo(() => {
    const filtered = attentionItems
      .filter((r) => !deletedResourceIds.includes(r.id) && !dismissedAttentionIds.includes(r.id))
    const map = new Map<string, Resource[]>()
    for (const r of filtered) {
      if (!map.has(r.projectId)) map.set(r.projectId, [])
      map.get(r.projectId)!.push(r)
    }
    return map
  }, [attentionItems, deletedResourceIds, dismissedAttentionIds])

  const recentlyAccessed = recentResources
    .filter((r) => !deletedResourceIds.includes(r.id) && r.lastAccessedAt !== null)
    .slice(0, recentItemsCount)

  const favouritedProjects = groupProjects.filter((p) => p.isFavourite)

  // Edit group handlers
  function openEditModal() {
    if (!group) return
    setEditModalName(group.name)
    setEditModalTags(group.tags)
    setShowEditModal(true)
  }

  if (!group) return null

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {projectMenuNode}
      {/* Edit group modal */}
      {showEditModal && (
        <EditGroupModal
          initialName={editModalName}
          initialTags={editModalTags}
          allGroupTagNames={allGroupTagNames}
          onClose={() => setShowEditModal(false)}
          onSave={async (newName, newTags) => {
            if (!group) return
            if (newName !== group.name) {
              await api.renameGroup(group.id, newName)
            }
            await api.setGroupTags(group.id, newTags)
            setShowEditModal(false)
          }}
        />
      )}

      {/* Instant search bar */}
      {searchActive && (
        <div className="px-4 py-2 border-b border-gray-700/60 flex-shrink-0">
          <ProjectSearchBar
            ref={searchBarRef}
            initialValue={searchInitialKey}
            onTermsChange={(terms) => setSearchTerms(terms)}
            onDismiss={handleSearchDismiss}
            placeholder="Search within group…"
          />
        </div>
      )}

      {/* Group header */}
      <div className="flex-shrink-0 px-5 py-3 border-b border-gray-700" style={{ minHeight: '54px' }}>
        <div className="flex items-center gap-3">
          <h1 className="text-base font-bold text-gray-100 leading-tight tracking-tight truncate flex-1">{group.name}</h1>
          <button
            type="button"
            onClick={openEditModal}
            className="text-xs text-gray-400 hover:text-gray-200 px-2 py-1 border border-gray-700 hover:border-gray-500"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            Edit group
          </button>
        </div>
        {group.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {group.tags.map((t) => (
              <span
                key={t}
                className="text-micro px-1.5 py-0.5 text-blue-300 bg-blue-900/30 border border-blue-700/50"
                style={{ borderRadius: 'var(--border-radius-sm)' }}
              >
                #{t}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto [scrollbar-gutter:stable] px-6 py-5 flex flex-col gap-6">
        {isFilterActive ? (
          matchingProjects.length === 0 && matchingResources.length === 0 ? (
            <p className="text-sm text-gray-500 mt-8 text-center">No results found.</p>
          ) : (
            <div className="flex flex-col gap-5">
              {matchingProjects.length > 0 && (
                <div>
                  <SectionHeader
                    label="Projects"
                    collapsed={searchProjCollapsed}
                    count={matchingProjects.length}
                    onToggle={() => { const n = !searchProjCollapsed; setSearchProjCollapsed(n) }}
                    controlsId="grph-srch-proj"
                  />
                  <CollapsePanel id="grph-srch-proj" open={!searchProjCollapsed}>
                    <div className="flex flex-wrap gap-3">
                      {matchingProjects.map((p) => (
                        <ProjectCard
                          key={p.id}
                          project={p}
                          onNavigate={() => navigateToProject(p.id)}
                          onToggleFavourite={() => toggleProjectFavourite(p.id)}
                          onContextMenu={(e) => handleProjectContextMenu(e, p.id)}
                          onGroupClick={p.groupName && group ? (e) => { e.stopPropagation(); navigateToGroupHome() } : undefined}
                        />
                      ))}
                    </div>
                  </CollapsePanel>
                </div>
              )}

              {matchingResources.length > 0 && (
                <div>
                  <SectionHeader
                    label="Resources"
                    collapsed={searchResCollapsed}
                    count={matchingResources.length}
                    onToggle={() => { const n = !searchResCollapsed; setSearchResCollapsed(n) }}
                    controlsId="grph-srch-res"
                  />
                  <CollapsePanel id="grph-srch-res" open={!searchResCollapsed}>
                    <div className="flex flex-col">
                      {matchingResources.map((r) => {
                        const project = projectMap[r.projectId]
                        const fields = matchedFieldsMap.get(r.id)
                        return (
                          <ResourceCard
                            key={r.id}
                            resource={r}
                            project={project}
                            activeTagIds={[]}
                            onTagClick={() => {}}
                            activeTerms={activeTerms}
                            projectIndicator={project ? { name: project.name, color: project.color } : undefined}
                            matchReason={matchReasonMap.get(r.id)}
                            flashMatchedFields={fields?.length ? fields : undefined}
                          />
                        )
                      })}
                    </div>
                  </CollapsePanel>
                </div>
              )}
            </div>
          )
        ) : (
          <>
            {/* Favourited Projects */}
            {favouritedProjects.length > 0 && (
              <section>
                <SectionHeader
                  label="Favourited Projects"
                  collapsed={favCollapsed}
                  count={favouritedProjects.length}
                  onToggle={() => { const n = !favCollapsed; setFavCollapsed(n); saveSectionCollapsed(`devhub_grphome_${groupId}_favs`, n) }}
                  controlsId="grph-favs"
                />
                <CollapsePanel id="grph-favs" open={!favCollapsed}>
                  <div className="flex flex-wrap gap-3">
                    {favouritedProjects.map((p) => (
                      <ProjectCard
                        key={p.id}
                        project={p}
                        onNavigate={() => navigateToProject(p.id)}
                        onToggleFavourite={() => toggleProjectFavourite(p.id)}
                        onContextMenu={(e) => handleProjectContextMenu(e, p.id)}
                        onGroupClick={p.groupName && group ? (e) => { e.stopPropagation(); navigateToGroupHome() } : undefined}
                      />
                    ))}
                  </div>
                </CollapsePanel>
              </section>
            )}

            {/* Needs Attention */}
            <section>
              <SectionHeader
                label="Needs Attention"
                collapsed={attentionCollapsed}
                count={[...attentionByProject.values()].flat().length}
                badgeVariant="attention"
                onToggle={() => { const n = !attentionCollapsed; setAttentionCollapsed(n); saveSectionCollapsed(`devhub_grphome_${groupId}_attn`, n) }}
                controlsId="grph-attention"
              />
              <CollapsePanel id="grph-attention" open={!attentionCollapsed}>
                {attentionByProject.size === 0 ? (
                  <p className="text-xs text-gray-500 px-1">✓ All clear — no resources need attention</p>
                ) : (
                  <div className="flex flex-col gap-1">
                    {[...attentionByProject.entries()].map(([projectId, items]) => {
                      const project = projectMap[projectId]
                      const isCollapsed = collapsedAttentionProjects.has(projectId)
                      return (
                        <div key={projectId}>
                          <button
                            className="w-full flex items-center gap-2 px-2 py-1.5 text-left hover:bg-gray-700/50"
                            style={project ? { backgroundColor: `${project.color}18` } : { backgroundColor: 'var(--clr-bg-elevated)' }}
                            onClick={() => setCollapsedAttentionProjects((prev) => {
                              const next = new Set(prev)
                              if (next.has(projectId)) next.delete(projectId)
                              else next.add(projectId)
                              return next
                            })}
                          >
                            <ChevronIcon size={10} color="var(--clr-text-dim)" direction={isCollapsed ? 'right' : 'down'} />
                            {project?.groupName && group && (
                              <GroupChip
                                name={project.groupName}
                                onClick={(e) => { e.stopPropagation(); setActiveGroupId(group.id); setActivePage('home'); setPendingGroupViewCmd({ action: 'reveal-for-group', id: group.id }) }}
                              />
                            )}
                            <button
                              className="text-xs font-medium truncate px-1.5 py-0.5 flex-shrink-0 max-w-[140px] cursor-pointer hover:brightness-125 transition-none"
                              style={{
                                color: project?.color ?? 'var(--clr-text-secondary)',
                                backgroundColor: project ? `${project.color}25` : 'transparent',
                                border: project ? `1px solid ${project.color}55` : 'none',
                                borderRadius: 'var(--border-radius-sm)',
                              }}
                              onClick={(e) => { e.stopPropagation(); if (project) { setActivePage({ type: 'project', projectId: project.id }); setPendingGroupViewCmd({ action: 'reveal-for-project', id: project.id }) } }}
                            >
                              {project?.name ?? 'Unknown project'}
                            </button>
                            <span className="flex-1" />
                            <CountBadge count={items.length} />
                          </button>
                          <CollapsePanel open={!isCollapsed}>
                            <div>
                              {items.map((r) => (
                                <ResourceCard key={r.id} resource={r} project={project} activeTagIds={[]} onTagClick={() => {}} />
                              ))}
                            </div>
                          </CollapsePanel>
                        </div>
                      )
                    })}
                  </div>
                )}
              </CollapsePanel>
            </section>

            {/* Recently Accessed */}
            <section>
              <SectionHeader
                label="Recently Accessed"
                collapsed={recentCollapsed}
                count={recentlyAccessed.length}
                onToggle={() => { const n = !recentCollapsed; setRecentCollapsed(n); saveSectionCollapsed(`devhub_grphome_${groupId}_recent`, n) }}
                controlsId="grph-recent"
              />
              <CollapsePanel id="grph-recent" open={!recentCollapsed}>
                {recentlyAccessed.length === 0 ? (
                  <p className="text-xs text-gray-300">No recently accessed resources.</p>
                ) : (
                  <div className="flex flex-col gap-0.5">
                    {recentlyAccessed.map((r) => {
                      const project = projectMap[r.projectId]
                      const typeDef = types.find((t) => t.id === r.type)
                      const typeColor = typeDef?.color ?? RESOURCE_TYPE_COLORS[r.type] ?? DEFAULT_TYPE_COLOR
                      const abbreviation = typeDef?.abbreviation ?? r.type.toUpperCase()
                      const isHovered = hoveredRecentId === r.id
                      return (
                        <div
                          key={r.id}
                          onClick={() => {
                            navigateToProject(r.projectId)
                            selectResource(r.id)
                            setProjectInfoPanelOpen(true)
                            // touch emits a resource event → refreshData via invalidation
                            api.touchResource(r.id)
                            setTimeout(() => {
                              setAnimationTarget({ resourceId: r.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
                            }, 120)
                          }}
                          onDoubleClick={() => {
                            const openKey = typeDef?.openFieldKey
                            const openField = openKey ? typeDef?.fields.find((f) => f.key === openKey) : undefined
                            const value = openKey === 'content'
                              ? r.content
                              : openKey ? (r.extra?.[`${r.type}__${openKey}`] ?? r.extra?.[openKey] ?? '') : ''
                            if (openField?.type === 'path' && value) api.openPath(value)
                            else if (openField?.type === 'url' && value) {
                              if (!value.startsWith('http://') && !value.startsWith('https://'))
                                useUIStore.getState().showCopyNotification('URL must start with http:// or https://', 'warning')
                              else
                                api.openExternal(value)
                            }
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            const typeDef2 = types.find((t) => t.id === r.type)
                            const copyKey = typeDef2?.copyFieldKey ?? undefined
                            const copyField = copyKey ? typeDef2?.fields.find((f) => f.key === copyKey) : undefined
                            api.showContextMenu({ type: 'resource', id: r.id, resourceType: r.type, copyFieldKey: copyKey, copyFieldLabel: copyField?.name })
                          }}
                          onMouseEnter={() => setHoveredRecentId(r.id)}
                          onMouseLeave={() => setHoveredRecentId(null)}
                          className="w-full flex items-center gap-3 px-3 py-2 text-left cursor-pointer"
                          style={{
                            borderLeft: `4px solid ${typeColor}`,
                            backgroundColor: isHovered ? 'var(--bg-elevated)' : `${typeColor}08`,
                            borderRadius: 0,
                          }}
                        >
                          <TypeBadge abbreviation={abbreviation} color={typeColor} />
                          <span className="flex-1 min-w-0 text-sm text-gray-200 truncate">{r.name}</span>
                          <div className="flex items-start gap-2 flex-shrink-0">
                            <div className="flex flex-col items-end gap-1">
                              {project?.groupName && group && (
                                <GroupChip
                                  name={project.groupName}
                                  onClick={(e) => { e.stopPropagation(); navigateToGroupHome() }}
                                />
                              )}
                              {project && (
                                <ProjectChip
                                  name={project.name}
                                  color={project.color}
                                  onClick={(e) => { e.stopPropagation(); navigateToProject(project.id) }}
                                />
                              )}
                              {r.tags.length > 0 && (
                                <div className="flex gap-1">
                                  {r.tags.slice(0, 3).map((t) => (
                                    <span
                                      key={t.id}
                                      className="text-micro px-1.5 py-0.5 flex-shrink-0"
                                      style={{
                                        color: typeColor,
                                        border: `1px solid ${typeColor}40`,
                                        backgroundColor: `${typeColor}14`,
                                        borderRadius: 'var(--border-radius-sm)',
                                      }}
                                    >
                                      #{t.name}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <span className="text-xs text-gray-500 w-14 text-right flex-shrink-0">
                              {timeAgo(r.lastAccessedAt)}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </CollapsePanel>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
