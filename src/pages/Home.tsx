import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { api } from '../utils/ipc'
import { useProjectContextMenu } from '../hooks/useProjectContextMenu'
import { useUIStore } from '../store/uiStore'
import { useSettingsStore } from '../store/settingsStore'
import { useResourceStore } from '../store/resourceStore'
import { useProjectStore } from '../store/projectStore'
import { useTagsInUse, useTagCatalogStore } from '../store/tagCatalogStore'
import { useLabelTagStore } from '../store/labelTagStore'
import { useGroupStore } from '../store/groupStore'
import { useInvalidation } from '../utils/dataEvents'
import { ResourceCard } from '../components/resources/ResourceCard'
import { CountBadge } from '../components/common/CountBadge'
import { CollapsePanel } from '../components/common/CollapsePanel'
import { SectionHeader } from '../components/common/SectionHeader'
import { PageBanner } from '../components/common/PageBanner'
import { HomeIcon, ChevronIcon, LayersIcon } from '../components/common/Icon'
import { ProjectForm } from '../components/projects/ProjectForm'
import { ProjectCard, ProjectChip, GroupChip } from '../components/projects/ProjectCard'
import { RESOURCE_TYPE_COLORS } from '../utils/resourceTypeColors'
import { DEFAULT_TYPE_COLOR } from '../utils/colors'
import { useTypeStore } from '../store/typeStore'
import { matchesSearchTerm, findFieldMatchReason, findAllMatchedFieldKeys } from '../utils/searchUtils'
import type { FieldMatchReason } from '../utils/searchUtils'
import { ProjectSearchBar, type ProjectSearchBarHandle, type SearchTerms } from '../components/search/ProjectSearchBar'
import { Highlight } from '../components/common/Highlight'
import { TypeBadge } from '../components/common/TypeBadge'
import type { Resource, Project, GroupRecord, TagCategory } from '../types'
import type { SearchChip } from '../store/uiStore'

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

// ── Home ──────────────────────────────────────────────────────────────────────

function loadSectionCollapsed(key: string): boolean {
  return localStorage.getItem(key) === 'true'
}
function saveSectionCollapsed(key: string, v: boolean) {
  localStorage.setItem(key, String(v))
}

export function Home() {
  const { deletedResourceIds, dismissedAttentionIds, selectResource, modalStack, setActivePage, setAnimationTarget, setActiveGroupId, setProjectInfoPanelOpen, setPendingGroupViewCmd } = useUIStore()
  const homeNavEvent = useUIStore((s) => s.homeNavEvent)
  const { resourcesByProject, fetchByProject, createResource } = useResourceStore()
  const { projects, toggleProjectFavourite } = useProjectStore()
  const { types } = useTypeStore()
  const recentItemsCount = useSettingsStore((s) => s.settings.recentItemsCount)
  const { handleProjectContextMenu, projectMenuNode } = useProjectContextMenu()

  const showResourceMenu = useCallback((r: Resource) => {
    const typeDef = types.find((t) => t.id === r.type)
    const copyKey = typeDef?.copyFieldKey ?? undefined
    const copyField = copyKey ? typeDef?.fields.find((f) => f.key === copyKey) : undefined
    api.showContextMenu({
      type: 'resource',
      id: r.id,
      resourceType: r.type,
      copyFieldKey: copyKey,
      copyFieldLabel: copyField?.name,
    })
  }, [types])
  const tags = useTagsInUse()
  const projectTagEntries = useLabelTagStore((s) => s.projectTags)
  const allProjectTagNames = useMemo(() => projectTagEntries.map((t) => t.name), [projectTagEntries])

  const groups = useGroupStore((s) => s.groups)
  const tagCategories = useTagCatalogStore((s) => s.categories)

  const [searchActive, setSearchActive] = useState(false)
  const [searchInitialKey, setSearchInitialKey] = useState('')
  const [restoreChips, setRestoreChips] = useState<SearchChip[]>([])
  const [searchTerms, setSearchTerms] = useState<SearchTerms>({ phrase: [], tag: [] })
  const [debouncedTerms, setDebouncedTerms] = useState<SearchTerms>({ phrase: [], tag: [] })
  const searchBarRef = useRef<ProjectSearchBarHandle>(null)
  const searchStateRef = useRef<{ chips: SearchChip[]; inputText: string }>({ chips: [], inputText: '' })
  const searchActiveRef = useRef(false)
  searchActiveRef.current = searchActive
  const modalStackRef = useRef(modalStack)
  modalStackRef.current = modalStack

  const [showProjectForm, setShowProjectForm] = useState(false)

  const [recentResources, setRecentResources] = useState<Resource[]>([])
  const [hoveredRecentId, setHoveredRecentId] = useState<string | null>(null)

  // File drag state (files from OS dropped onto favourited project cards)
  const [favFileDragTargetId, setFavFileDragTargetId] = useState<string | null>(null)
  const favFileDragCounters = useRef<Record<string, number>>({})
  const homeDragContainerRef = useRef<HTMLDivElement>(null)

  // Collapse state for Needs Attention projects
  const [collapsedAttentionProjects, setCollapsedAttentionProjects] = useState<Set<string>>(new Set())

  // Section-level collapse states (persisted)
  const [favCollapsed, setFavCollapsed] = useState(() => loadSectionCollapsed('devhub_home_sec_favs'))
  const [attentionCollapsed, setAttentionCollapsed] = useState(() => loadSectionCollapsed('devhub_home_sec_attention'))
  const [recentCollapsed, setRecentCollapsed] = useState(() => loadSectionCollapsed('devhub_home_sec_recent'))
  const [searchProjCollapsed, setSearchProjCollapsed] = useState(() => loadSectionCollapsed('devhub_home_sec_srch_proj'))
  const [searchResCollapsed, setSearchResCollapsed] = useState(() => loadSectionCollapsed('devhub_home_sec_srch_res'))
  const [searchGroupsCollapsed, setSearchGroupsCollapsed] = useState(() => loadSectionCollapsed('devhub_home_sec_srch_grps'))
  const [searchCatCollapsed, setSearchCatCollapsed] = useState(() => loadSectionCollapsed('devhub_home_sec_srch_cats'))

  // 150ms debounce on search terms
  const searchTermsKey = [...searchTerms.phrase, '|', ...searchTerms.tag].join('\x00')
  useEffect(() => {
    const id = setTimeout(() => setDebouncedTerms(searchTerms), 150)
    return () => clearTimeout(id)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTermsKey])

  // Handle home navigation events (fresh = clear search, restore = load saved search)
  const lastHandledNavTsRef = useRef(0)
  const handleSearchDismissRef = useRef<() => void>(() => {})
  useEffect(() => {
    if (!homeNavEvent) return
    if (homeNavEvent.ts <= lastHandledNavTsRef.current) return
    lastHandledNavTsRef.current = homeNavEvent.ts
    if (homeNavEvent.type === 'fresh') {
      handleSearchDismissRef.current()
    } else {
      if (searchActiveRef.current) return
      const saved = useUIStore.getState().homeSearchState
      if (!saved || (saved.chips.length === 0 && !saved.inputText)) return
      setRestoreChips(saved.chips)
      setSearchInitialKey(saved.inputText)
      setSearchActive(true)
    }
  }, [homeNavEvent])

  // Save search state on unmount
  useEffect(() => {
    return () => {
      const { chips, inputText } = searchStateRef.current
      if (chips.length > 0 || inputText) {
        useUIStore.getState().setHomeSearchState({ chips, inputText })
      } else {
        useUIStore.getState().setHomeSearchState(null)
      }
    }
  }, [])

  const refreshRecent = useCallback(() => {
    api.search('', {}).then(setRecentResources)
  }, [])

  useEffect(() => {
    refreshRecent()
  }, [])

  // Merged, deduplicated tag list for search autocomplete (resource tags + project labels + custom tag fields)
  const allTagSuggestions = useMemo(() => {
    const seen = new Set<string>()
    const result: { id: string; name: string }[] = []
    for (const t of tags) {
      if (!seen.has(t.name)) { seen.add(t.name); result.push(t) }
    }
    for (const name of allProjectTagNames) {
      if (!seen.has(name)) { seen.add(name); result.push({ id: `ptag:${name}`, name }) }
    }
    return result
  }, [tags, allProjectTagNames])

  const projectIds = projects.map((p) => p.id).join(',')
  useEffect(() => {
    for (const p of projects) {
      fetchByProject(p.id)
    }
  }, [projectIds])

  // Recents are an aggregate (ordered by last_accessed_at) — refetch once per
  // resource-affecting batch. This replaces both the per-file watcher
  // subscriptions and the resource-store subscribe/debounce hack: watcher
  // imports, edits, deletes, and touches (open/copy) all land here coalesced.
  useInvalidation(['resource'], refreshRecent)

  // Keyboard listener: printable key while unfocused → activate instant search
  // Uses refs so the listener is registered once and never re-registers (no missed-keystroke gaps)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (modalStackRef.current.length > 0) return

      const target = e.target as HTMLElement
      const isInputFocused =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable

      if (e.key === 'Escape' && searchActiveRef.current && !isInputFocused) {
        e.preventDefault()
        handleSearchDismissRef.current()
        return
      }

      // Ctrl+V: paste clipboard text into search
      if (e.ctrlKey && e.key === 'v' && !isInputFocused) {
        e.preventDefault()
        navigator.clipboard.readText().then((text) => {
          const trimmed = text.trim()
          if (!trimmed) return
          if (searchActiveRef.current) {
            searchBarRef.current?.focusAndAppend(trimmed)
          } else {
            setSearchInitialKey(trimmed)
            setSearchActive(true)
          }
        }).catch(() => {})
        return
      }

      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return

      if (searchActiveRef.current) {
        if (!isInputFocused) {
          e.preventDefault()
          searchBarRef.current?.focusAndAppend(e.key)
        }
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

  // ─── Fav card file drag handlers ──────────────────────────────────────────

  function handleFavFileDragEnter(e: React.DragEvent, projectId: string) {
    if (!e.dataTransfer.types.includes('Files')) return
    favFileDragCounters.current[projectId] = (favFileDragCounters.current[projectId] ?? 0) + 1
    setFavFileDragTargetId(projectId)
  }

  function handleFavFileDragLeave(projectId: string) {
    favFileDragCounters.current[projectId] = Math.max((favFileDragCounters.current[projectId] ?? 1) - 1, 0)
    if (favFileDragCounters.current[projectId] === 0) {
      setFavFileDragTargetId((prev) => (prev === projectId ? null : prev))
    }
  }

  function handleFavFileDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  async function handleFavFileDrop(e: React.DragEvent, projectId: string) {
    e.preventDefault()
    favFileDragCounters.current = {}
    setFavFileDragTargetId(null)
    const files = Array.from(e.dataTransfer.files)
    await Promise.all(
      files.map((file) => {
        const base = file.name
        const ext = base.includes('.') ? base.slice(base.lastIndexOf('.')) : ''
        const name = ext ? base.slice(0, base.lastIndexOf('.')) : base
        return createResource({ projectId, type: 'unassigned', name, addedViaWatcher: true })
      }),
    )
  }

  function handleSearchDismiss() {
    setSearchActive(false)
    setSearchTerms({ phrase: [], tag: [] })
    setDebouncedTerms({ phrase: [], tag: [] })
    setSearchInitialKey('')
    setRestoreChips([])
    searchStateRef.current = { chips: [], inputText: '' }
    useUIStore.getState().setHomeSearchState(null)
    setAnimationTarget(null)
  }
  handleSearchDismissRef.current = handleSearchDismiss

  const projectMap = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p])),
    [projects],
  )

  function navigateToGroup(e: React.MouseEvent, groupName: string) {
    e.stopPropagation()
    const group = groups.find((g) => g.name === groupName)
    if (!group) return
    setActiveGroupId(group.id)
    setActivePage('home')
    setPendingGroupViewCmd({ action: 'reveal-for-group', id: group.id })
  }

  function navigateToProject(projectId: string) {
    setActivePage({ type: 'project', projectId })
    setPendingGroupViewCmd({ action: 'reveal-for-project', id: projectId })
  }

  const isFilterActive = debouncedTerms.phrase.length > 0 || debouncedTerms.tag.length > 0

  // All terms combined for highlighting
  const activeTerms = useMemo(
    () => [...debouncedTerms.phrase, ...debouncedTerms.tag].map((t) => t.trim().toLowerCase()).filter(Boolean),
    [debouncedTerms],
  )

  // Groups that match the search terms
  const matchingGroups = useMemo(() => {
    if (!isFilterActive) return []
    return groups.filter((g) => {
      for (const term of debouncedTerms.phrase) {
        const nameMatch = g.name.toLowerCase().includes(term)
        const tagMatch = g.tags.some((t) => t.toLowerCase().includes(term))
        if (!nameMatch && !tagMatch) return false
      }
      for (const term of debouncedTerms.tag) {
        if (!g.tags.some((t) => t.toLowerCase().includes(term))) return false
      }
      return true
    }).sort((a, b) => a.name.localeCompare(b.name))
  }, [isFilterActive, debouncedTerms, groups])

  // Projects that match the search terms
  const matchingProjects = useMemo(() => {
    if (!isFilterActive) return []
    return projects
      .filter((p) => {
        for (const term of debouncedTerms.phrase) {
          const nameMatch = p.name.toLowerCase().includes(term)
          const tagMatch = p.projectTags.some((t) => t.toLowerCase().includes(term))
          const groupMatch = p.groupName.toLowerCase().includes(term)
          if (!nameMatch && !tagMatch && !groupMatch) return false
        }
        for (const term of debouncedTerms.tag) {
          if (!p.projectTags.some((t) => t.toLowerCase().includes(term))) return false
        }
        return true
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [isFilterActive, debouncedTerms, projects])

  // Individual resources that match the search terms
  const matchingResources = useMemo(() => {
    if (!isFilterActive) return []
    const allResources = Object.values(resourcesByProject).flat().filter((r) => !deletedResourceIds.includes(r.id))
    return allResources
      .filter((r) => {
        for (const term of debouncedTerms.phrase) {
          if (!matchesSearchTerm(r, term, types)) return false
        }
        for (const term of debouncedTerms.tag) {
          if (!r.tags.some((t) => t.name.toLowerCase().includes(term))) return false
        }
        return true
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [isFilterActive, debouncedTerms, resourcesByProject, deletedResourceIds, types])

  const matchingCategories = useMemo(() => {
    if (!isFilterActive || debouncedTerms.phrase.length === 0) return []
    return tagCategories.filter((c) =>
      debouncedTerms.phrase.every((term) => c.name.toLowerCase().includes(term))
    )
  }, [isFilterActive, debouncedTerms.phrase, tagCategories])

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

  // Attention items
  const allStoreResources = Object.values(resourcesByProject).flat()
  const attentionItems = allStoreResources
    .filter((r) => !deletedResourceIds.includes(r.id) && !dismissedAttentionIds.includes(r.id))
    .filter((r) => r.addedViaWatcher || r.isMissing)
    .sort((a, b) => b.createdAt - a.createdAt)

  const attentionByProject = new Map<string, Resource[]>()
  for (const r of attentionItems) {
    if (!attentionByProject.has(r.projectId)) attentionByProject.set(r.projectId, [])
    attentionByProject.get(r.projectId)!.push(r)
  }

  // Recently accessed
  const recentlyAccessed = recentResources
    .filter((r) => !deletedResourceIds.includes(r.id) && r.lastAccessedAt !== null)
    .sort((a, b) => (b.lastAccessedAt ?? 0) - (a.lastAccessedAt ?? 0))
    .slice(0, recentItemsCount)

  // Favourited projects
  const favouritedProjects = projects.filter((p) => p.isFavourite)

  const totalAttention = attentionItems.length

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {projectMenuNode}
      <PageBanner
        icon={<HomeIcon size={16} color="var(--clr-text-muted)" />}
        title="Home"
        stats={[
          { label: projects.length === 1 ? 'project' : 'projects', value: projects.length },
          { label: groups.length === 1 ? 'group' : 'groups', value: groups.length },
          ...(totalAttention > 0 ? [{ label: totalAttention === 1 ? 'needs attention' : 'need attention', value: totalAttention }] : []),
        ]}
        searchActive={searchActive}
        searchSlot={
          <ProjectSearchBar
            ref={searchBarRef}
            initialValue={searchInitialKey}
            initialChips={restoreChips}
            resourceTags={allTagSuggestions}
            onTermsChange={(terms) => setSearchTerms(terms)}
            onDismiss={handleSearchDismiss}
            onStateChange={(chips, inputText) => { searchStateRef.current = { chips, inputText } }}
            placeholder="Search projects, resources, tags…"
          />
        }
      />

      <div className="flex-1 overflow-y-auto [scrollbar-gutter:stable] px-6 py-5 flex flex-col gap-6">
        {isFilterActive ? (
          /* ── Search results view ── */
          matchingGroups.length === 0 && matchingProjects.length === 0 && matchingResources.length === 0 && matchingCategories.length === 0 ? (
            <p className="text-sm text-gray-500 mt-8 text-center">
              {activeTerms.length > 0
                ? `No results for "${activeTerms.join(' ')}"`
                : 'No matches found.'}
            </p>
          ) : (
            <div className="flex flex-col gap-5">
              {/* ── Groups section ── */}
              {matchingGroups.length > 0 && (
                <div>
                  <SectionHeader
                    label="Groups"
                    collapsed={searchGroupsCollapsed}
                    count={matchingGroups.length}
                    onToggle={() => { const n = !searchGroupsCollapsed; setSearchGroupsCollapsed(n); saveSectionCollapsed('devhub_home_sec_srch_grps', n) }}
                    controlsId="sec-srch-grps"
                  />
                  <CollapsePanel id="sec-srch-grps" open={!searchGroupsCollapsed}>
                    <div className="flex flex-wrap gap-3">
                      {matchingGroups.map((g) => {
                        const groupProjects = projects.filter((p) => p.groupName === g.name)
                        return (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => {
                              setActiveGroupId(g.id)
                              setActivePage('home')
                              handleSearchDismiss()
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault()
                              api.showContextMenu({ type: 'group-header', groupKey: g.id, groupName: g.name })
                            }}
                            className="text-left flex flex-col gap-1 px-3 py-2 border border-gray-700 hover:border-gray-500 bg-gray-800/50 hover:bg-gray-700/40"
                            style={{ width: 200, flexShrink: 0, borderRadius: 'var(--border-radius-md)' }}
                          >
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-gray-100 truncate flex-1">{g.name}</span>
                              <CountBadge count={groupProjects.length} />
                            </div>
                            {g.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {g.tags.map((t) => (
                                  <span
                                    key={t}
                                    className="text-micro px-1 py-px text-blue-300 bg-blue-900/30 border border-blue-700/40"
                                    style={{ borderRadius: 'var(--border-radius-sm)' }}
                                  >
                                    {t}
                                  </span>
                                ))}
                              </div>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </CollapsePanel>
                </div>
              )}

              {/* ── Projects section ── */}
              {matchingProjects.length > 0 && (
                <div>
                  <SectionHeader
                    label="Projects"
                    collapsed={searchProjCollapsed}
                    count={matchingProjects.length}
                    onToggle={() => { const n = !searchProjCollapsed; setSearchProjCollapsed(n); saveSectionCollapsed('devhub_home_sec_srch_proj', n) }}
                    controlsId="sec-srch-proj"
                  />
                  <CollapsePanel id="sec-srch-proj" open={!searchProjCollapsed}>
                    <div className="flex flex-wrap gap-3">
                      {matchingProjects.map((p) => (
                        <ProjectCard
                          key={p.id}
                          project={p}
                          onNavigate={() => { setActivePage({ type: 'project', projectId: p.id }); handleSearchDismiss() }}
                          onToggleFavourite={() => toggleProjectFavourite(p.id)}
                          onContextMenu={(e) => handleProjectContextMenu(e, p.id)}
                          onGroupClick={p.groupName ? (e) => navigateToGroup(e, p.groupName) : undefined}
                        />
                      ))}
                    </div>
                  </CollapsePanel>
                </div>
              )}

              {/* ── Tag Categories section ── */}
              {matchingCategories.length > 0 && (
                <div>
                  <SectionHeader
                    label="Tag Categories"
                    collapsed={searchCatCollapsed}
                    count={matchingCategories.length}
                    onToggle={() => { const n = !searchCatCollapsed; setSearchCatCollapsed(n); saveSectionCollapsed('devhub_home_sec_srch_cats', n) }}
                    controlsId="sec-srch-cats"
                  />
                  <CollapsePanel id="sec-srch-cats" open={!searchCatCollapsed}>
                    <div className="flex flex-wrap gap-3">
                      {matchingCategories.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setActivePage('allTags')}
                          className="flex items-center gap-2 px-3 py-2 border border-gray-700 hover:border-gray-500 bg-gray-800/50 hover:bg-gray-700/40"
                          style={{ borderRadius: 'var(--border-radius-md)' }}
                        >
                          <span className="text-xs font-semibold text-gray-200">{c.name}</span>
                        </button>
                      ))}
                    </div>
                  </CollapsePanel>
                </div>
              )}

              {/* ── Resources section ── */}
              {matchingResources.length > 0 && (
                <div>
                  <SectionHeader
                    label="Resources"
                    collapsed={searchResCollapsed}
                    count={matchingResources.length}
                    onToggle={() => { const n = !searchResCollapsed; setSearchResCollapsed(n); saveSectionCollapsed('devhub_home_sec_srch_res', n) }}
                    controlsId="sec-srch-res"
                  />
                  <CollapsePanel id="sec-srch-res" open={!searchResCollapsed}>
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
        ) : projects.length === 0 ? (
          /* ── First-run empty state ── */
          <div className="flex flex-col items-center justify-center flex-1 gap-4 py-16">
            <LayersIcon size={40} color="var(--clr-text-dim)" />
            <div className="text-center">
              <p className="text-base font-semibold text-gray-200">No projects yet</p>
              <p className="text-sm text-gray-500 mt-1">Create one to get started</p>
            </div>
            <button
              type="button"
              onClick={() => setShowProjectForm(true)}
              className="px-4 py-2 text-sm btn-primary"
            >
              Create project
            </button>
          </div>
        ) : (
          /* ── Idle home view ── */
          <>
            {/* ── Favourited Projects ── */}
            {favouritedProjects.length > 0 && (
              <section>
                <SectionHeader
                  label="Favourited Projects"
                  collapsed={favCollapsed}
                  count={favouritedProjects.length}
                  onToggle={() => { const n = !favCollapsed; setFavCollapsed(n); saveSectionCollapsed('devhub_home_sec_favs', n) }}
                  controlsId="sec-favs"
                />
                <CollapsePanel id="sec-favs" open={!favCollapsed}>
                  <div className="flex flex-wrap gap-3">
                    {favouritedProjects.map((p) => (
                      <ProjectCard
                        key={p.id}
                        project={p}
                        onNavigate={() => setActivePage({ type: 'project', projectId: p.id })}
                        onToggleFavourite={() => toggleProjectFavourite(p.id)}
                        onContextMenu={(e) => handleProjectContextMenu(e, p.id)}
                        onGroupClick={p.groupName ? (e) => navigateToGroup(e, p.groupName) : undefined}
                        isFileDragTarget={favFileDragTargetId === p.id}
                        onFileDragEnter={(e) => handleFavFileDragEnter(e, p.id)}
                        onFileDragLeave={() => handleFavFileDragLeave(p.id)}
                        onFileDragOver={handleFavFileDragOver}
                        onFileDrop={(e) => handleFavFileDrop(e, p.id)}
                      />
                    ))}
                  </div>
                </CollapsePanel>
              </section>
            )}

            {/* ── Needs Attention ── */}
            <section>
              <SectionHeader
                label="Needs Attention"
                collapsed={attentionCollapsed}
                count={attentionItems.length}
                badgeVariant="attention"
                onToggle={() => { const n = !attentionCollapsed; setAttentionCollapsed(n); saveSectionCollapsed('devhub_home_sec_attention', n) }}
                controlsId="sec-attention"
              />
              <CollapsePanel id="sec-attention" open={!attentionCollapsed}>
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
                            aria-label={isCollapsed ? `Expand ${project?.name ?? 'project'}` : `Collapse ${project?.name ?? 'project'}`}
                            style={project ? { backgroundColor: `${project.color}18` } : { backgroundColor: 'var(--clr-border)' }}
                            onClick={() =>
                              setCollapsedAttentionProjects((prev) => {
                                const next = new Set(prev)
                                if (next.has(projectId)) next.delete(projectId)
                                else next.add(projectId)
                                return next
                              })
                            }
                          >
                            <ChevronIcon size={10} direction={isCollapsed ? 'right' : 'down'} />
                            {project?.groupName && (
                              <GroupChip
                                name={project.groupName}
                                onClick={(e) => navigateToGroup(e, project.groupName)}
                              />
                            )}
                            {/* Project name chip — click navigates to project + reveals sidebar group */}
                            <button
                              className="text-xs font-medium truncate px-1.5 py-0.5 flex-shrink-0 max-w-[140px] cursor-pointer hover:brightness-125 transition-none"
                              style={{
                                color: project?.color ?? 'var(--clr-text-secondary)',
                                backgroundColor: project ? `${project.color}25` : 'transparent',
                                border: project ? `1px solid ${project.color}55` : 'none',
                                borderRadius: 'var(--border-radius-sm)',
                              }}
                              onClick={(e) => { e.stopPropagation(); if (project) navigateToProject(project.id) }}
                            >
                              {project?.name ?? 'Unknown project'}
                            </button>
                            <span className="flex-1" />
                            <CountBadge count={items.length} />
                          </button>
                          <CollapsePanel open={!isCollapsed}>
                            <div>
                              {items.map((r) => (
                                <ResourceCard
                                  key={r.id}
                                  resource={r}
                                  project={project}
                                  activeTagIds={[]}
                                  onTagClick={() => {}}
                                />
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

            {/* ── Recently Accessed ── */}
            <section>
              <SectionHeader
                label="Recently Accessed"
                collapsed={recentCollapsed}
                count={recentlyAccessed.length}
                onToggle={() => { const n = !recentCollapsed; setRecentCollapsed(n); saveSectionCollapsed('devhub_home_sec_recent', n) }}
                controlsId="sec-recent"
              />
              <CollapsePanel id="sec-recent" open={!recentCollapsed}>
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
                          setActivePage({ type: 'project', projectId: r.projectId })
                          selectResource(r.id)
                          setProjectInfoPanelOpen(true)
                          api.touchResource(r.id).then(() => refreshRecent())
                          // Delay animation until after the project page mounts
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
                        onContextMenu={(e) => { e.preventDefault(); showResourceMenu(r) }}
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
                            {project?.groupName && (
                              <GroupChip
                                name={project.groupName}
                                onClick={(e) => navigateToGroup(e, project.groupName)}
                              />
                            )}
                            {project && (
                              <ProjectChip
                                name={project.name}
                                color={project.color}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setActivePage({ type: 'project', projectId: project.id })
                                }}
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

      {showProjectForm && (
        <ProjectForm
          onClose={() => setShowProjectForm(false)}
          onCreated={(project) => {
            setShowProjectForm(false)
            setActivePage({ type: 'project', projectId: project.id })
          }}
        />
      )}
    </div>
  )
}
