import React, { useEffect, useState, useRef, useMemo } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import type { Layout } from 'react-resizable-panels'
import { api } from '../utils/ipc'
import { useUIStore } from '../store/uiStore'
import { useTagCatalogStore } from '../store/tagCatalogStore'
import { useLabelTagStore, ensureLabelTagsLoaded } from '../store/labelTagStore'
import { PageBanner } from '../components/common/PageBanner'
import { TagIcon } from '../components/common/Icon'
import { ProjectSearchBar, type ProjectSearchBarHandle } from '../components/search/ProjectSearchBar'
import { TagDetailPane } from '../components/tags/TagDetailPane'
import { ResourceResultsPane } from '../components/tags/ResourceResultsPane'
import { TagSectionPanel, type SectionTag, type SectionCategory, type TagSectionOps, type TagSectionPanelHandle } from '../components/tags/TagSectionPanel'
import { useTagStats } from '../hooks/useTagStats'
import { useMultiTagStats } from '../hooks/useMultiTagStats'
import { useProjectTagStats } from '../hooks/useProjectTagStats'
import { useGroupTagStats } from '../hooks/useGroupTagStats'
import { useProjectTagNestedTags } from '../hooks/useProjectTagNestedTags'
import { useGroupTagNestedTags } from '../hooks/useGroupTagNestedTags'
import { usePreservedState, usePreservedScroll, useEffectOnDepChange } from '../hooks/usePreservedPageState'
import type { SearchChip } from '../store/uiStore'
import type {
  TagCategory,
  TagWithCountAndCategory,
  ProjectTagCategory,
  ProjectTagEntry,
  GroupTagCategory,
  GroupTagEntry,
  TagScope,
  TypeFilter,
} from '../types'

const PANEL_LAYOUT_KEY = 'devhub:3pane-layout'
function loadPanelLayout(): Layout | undefined {
  try {
    const raw = localStorage.getItem(PANEL_LAYOUT_KEY)
    return raw ? (JSON.parse(raw) as Layout) : undefined
  } catch {
    return undefined
  }
}

export type TagSelection =
  | { scope: 'resource'; tagIds: string[] }
  | { scope: 'project'; tagName: string }
  | { scope: 'group'; tagName: string }

export function AllTags() {
  const modalStack = useUIStore((s) => s.modalStack)

  // All three tag scopes come from shared live stores (patched/refreshed by
  // data events, warm since app start) — no mount fetches, no page-state
  // mirror keys for the data itself.
  const resTagsWithCat = useTagCatalogStore((s) => s.tags)
  const resCategories = useTagCatalogStore((s) => s.categories)
  const resCatalogLoaded = useTagCatalogStore((s) => s.loaded)

  const projTags = useLabelTagStore((s) => s.projectTags)
  const projCategories = useLabelTagStore((s) => s.projectCategories)
  const grpTags = useLabelTagStore((s) => s.groupTags)
  const grpCategories = useLabelTagStore((s) => s.groupCategories)
  const labelTagsLoaded = useLabelTagStore((s) => s.loaded)

  // Selection (one selected across all scopes)
  const [tagSelection, setTagSelection] = usePreservedState<TagSelection | null>('allTags:tagSelection', null)

  // Pane-3 filter for resource tag scope (project or group)
  const [resTagFilter, setResTagFilter] = usePreservedState<TypeFilter | null>('allTags:resTagFilter', null)
  const resTagFilterRef = useRef(resTagFilter)
  resTagFilterRef.current = resTagFilter

  // Sort (global across all sections)
  const [sortMode, setSortMode] = usePreservedState<'usage' | 'alpha'>('allTags:sortMode', 'usage')

  // Search
  const [searchActive, setSearchActive] = usePreservedState('allTags:searchActive', false)
  const [searchInitialKey, setSearchInitialKey] = useState('')
  const [searchTerms, setSearchTerms] = usePreservedState<string[]>('allTags:searchTerms', [])
  // Live chips/input of the search bar, mirrored via onStateChange so a
  // preserved mount can rehydrate the bar through its mount-only props
  const [searchBarState, setSearchBarState] = usePreservedState<{ chips: SearchChip[]; inputText: string } | null>('allTags:searchBar', null)

  const searchBarRef = useRef<ProjectSearchBarHandle>(null)
  const modalStackRef = useRef(modalStack)
  modalStackRef.current = modalStack
  const searchActiveRef = useRef(searchActive)
  searchActiveRef.current = searchActive

  const resPanelRef = useRef<TagSectionPanelHandle>(null)
  const projPanelRef = useRef<TagSectionPanelHandle>(null)
  const grpPanelRef = useRef<TagSectionPanelHandle>(null)

  useEffect(() => {
    // Belt-and-suspenders: initDataEvents warms the stores at app start, but
    // an isolated mount (tests, future entry points) must not render forever
    // against unloaded stores
    if (!useTagCatalogStore.getState().loaded) void useTagCatalogStore.getState().fetchCatalog()
    ensureLabelTagsLoaded()
  }, [])

  // Selection pruning is derived from the live stores: a tag deleted anywhere
  // (this window, the other window, the watcher) drops out of the selection
  // as soon as the event lands. Guarded on `loaded` so a restored selection
  // is never pruned against a not-yet-fetched store.
  useEffect(() => {
    if (!resCatalogLoaded) return
    setTagSelection((prev) => {
      if (prev?.scope !== 'resource') return prev
      const valid = prev.tagIds.filter((id) => resTagsWithCat.some((t) => t.id === id))
      if (valid.length === prev.tagIds.length) return prev
      return valid.length > 0 ? { scope: 'resource', tagIds: valid } : null
    })
  }, [resCatalogLoaded, resTagsWithCat])

  useEffect(() => {
    if (!labelTagsLoaded) return
    setTagSelection((prev) => {
      if (!prev || prev.scope === 'resource') return prev
      if (prev.scope === 'project') {
        return projTags.some((t) => t.name === prev.tagName) ? prev : null
      }
      return grpTags.some((t) => t.name === prev.tagName) ? prev : null
    })
  }, [labelTagsLoaded, projTags, grpTags])

  // Clear pane-3 filter whenever tag selection changes (but not on a mount
  // that restored both selection and filter together)
  useEffectOnDepChange(() => { setResTagFilter(null) }, [tagSelection])

  // Pane 1 scroll position — restore once the tag sections have rendered
  const totalTagCount = resTagsWithCat.length + projTags.length + grpTags.length
  const p1Scroll = usePreservedScroll<HTMLDivElement>('allTags:p1Scroll', totalTagCount > 0)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (modalStackRef.current.length > 0) return
      const target = e.target as HTMLElement
      const isInputFocused = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable

      if (e.key === 'Escape' && resTagFilterRef.current && !searchActiveRef.current && !isInputFocused) {
        e.preventDefault()
        setResTagFilter(null)
        return
      }

      if (e.key === 'Escape' && searchActiveRef.current && !isInputFocused) {
        e.preventDefault()
        setSearchActive(false)
        setSearchTerms([])
        setSearchInitialKey('')
        setSearchBarState(null)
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

  const activeTerms = searchTerms.map((t) => t.trim().toLowerCase()).filter(Boolean)
  const defaultPanelLayout = useMemo(() => loadPanelLayout() ?? { p1: 27, p2: 37, p3: 36 }, [])

  // Selection-derived values
  const selectedResourceTagId = tagSelection?.scope === 'resource' ? (tagSelection.tagIds[0] ?? null) : null
  const selectedProjectTagName = tagSelection?.scope === 'project' ? tagSelection.tagName : null
  const selectedGroupTagName = tagSelection?.scope === 'group' ? tagSelection.tagName : null

  const selectedResourceTagIds = tagSelection?.scope === 'resource' ? tagSelection.tagIds : []
  const isMultiSelect = selectedResourceTagIds.length > 1

  const resourceTagStats = useTagStats(selectedResourceTagId)
  const multiTagStats = useMultiTagStats(selectedResourceTagIds)
  const projectTagStats = useProjectTagStats(selectedProjectTagName)
  const groupTagStats = useGroupTagStats(selectedGroupTagName)
  const projectTagNestedTags = useProjectTagNestedTags(selectedProjectTagName)
  const groupTagNestedTags = useGroupTagNestedTags(selectedGroupTagName)

  function navigateToTag(scope: TagScope, key: string) {
    if (scope === 'resource') {
      setTagSelection({ scope: 'resource', tagIds: [key] })
      resPanelRef.current?.reveal(key)
    } else if (scope === 'project') {
      setTagSelection({ scope: 'project', tagName: key })
      projPanelRef.current?.reveal(key)
    } else {
      setTagSelection({ scope: 'group', tagName: key })
      grpPanelRef.current?.reveal(key)
    }
  }

  const selectedResourceTag = useMemo(
    () => (selectedResourceTagId ? (resTagsWithCat.find((t) => t.id === selectedResourceTagId) ?? null) : null),
    [selectedResourceTagId, resTagsWithCat],
  )

  const selectedResourceTags = useMemo(
    () =>
      tagSelection?.scope === 'resource'
        ? tagSelection.tagIds
            .map((id) => resTagsWithCat.find((t) => t.id === id))
            .filter((t): t is TagWithCountAndCategory => t !== undefined)
        : [],
    [tagSelection, resTagsWithCat],
  )

  function handleDeselectResourceTag(tagId: string) {
    if (tagSelection?.scope !== 'resource') return
    const next = tagSelection.tagIds.filter((id) => id !== tagId)
    setTagSelection(next.length > 0 ? { scope: 'resource', tagIds: next } : null)
  }
  const selectedProjectTag = useMemo(
    () => (selectedProjectTagName ? (projTags.find((t) => t.name === selectedProjectTagName) ?? null) : null),
    [selectedProjectTagName, projTags],
  )
  const selectedGroupTag = useMemo(
    () => (selectedGroupTagName ? (grpTags.find((t) => t.name === selectedGroupTagName) ?? null) : null),
    [selectedGroupTagName, grpTags],
  )

  const totalCount = resTagsWithCat.length + projTags.length + grpTags.length

  // Combined tag list for banner search autocomplete — usage-sorted, deduplicated by name
  const allTagsForSearch = useMemo<{ id: string; name: string }[]>(() => {
    const byName = new Map<string, number>()
    for (const t of resTagsWithCat) byName.set(t.name, (byName.get(t.name) ?? 0) + t.count)
    for (const t of projTags) byName.set(t.name, (byName.get(t.name) ?? 0) + t.count)
    for (const t of grpTags) byName.set(t.name, (byName.get(t.name) ?? 0) + t.count)
    return [...byName.entries()]
      .sort(([nameA, countA], [nameB, countB]) => countB - countA || nameA.localeCompare(nameB))
      .map(([name]) => ({ id: name, name }))
  }, [resTagsWithCat, projTags, grpTags])

  // Adapt data to SectionTag/SectionCategory for each panel
  const resSectionTags = useMemo<SectionTag[]>(
    () => resTagsWithCat.map((t) => ({ key: t.id, name: t.name, count: t.count, categoryId: t.categoryId })),
    [resTagsWithCat],
  )
  const resSectionCats = useMemo<SectionCategory[]>(
    () => resCategories.map((c) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder, createdAt: c.createdAt })),
    [resCategories],
  )

  const projSectionTags = useMemo<SectionTag[]>(
    () => projTags.map((t) => ({ key: t.name, name: t.name, count: t.count, categoryId: t.categoryId })),
    [projTags],
  )
  const projSectionCats = useMemo<SectionCategory[]>(
    () => projCategories.map((c) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder, createdAt: c.createdAt })),
    [projCategories],
  )

  const grpSectionTags = useMemo<SectionTag[]>(
    () => grpTags.map((t) => ({ key: t.name, name: t.name, count: t.count, categoryId: t.categoryId })),
    [grpTags],
  )
  const grpSectionCats = useMemo<SectionCategory[]>(
    () => grpCategories.map((c) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder, createdAt: c.createdAt })),
    [grpCategories],
  )

  // Ops per section
  const resourceOps = useMemo<TagSectionOps>(() => ({
    renameTag: (tagId, newName) => api.renameTag(tagId, newName),
    deleteTag: (tagId) => api.deleteTag(tagId),
    assignTagToCategory: (tagId, catId) => api.assignTagToCategory(tagId, catId),
    createCategory: (name) => api.createTagCategory(name),
    renameCategory: (id, name) => api.renameTagCategory(id, name),
    deleteCategory: (id) => api.deleteTagCategory(id),
  }), [])

  const projectOps = useMemo<TagSectionOps>(() => ({
    renameTag: (name, newName) => api.renameProjectTag(name, newName),
    deleteTag: (name) => api.deleteProjectTag(name),
    assignTagToCategory: (name, catId) => api.assignProjectTagToCategory(name, catId),
    createCategory: (name) => api.createProjectTagCategory(name),
    renameCategory: (id, name) => api.renameProjectTagCategory(id, name),
    deleteCategory: (id) => api.deleteProjectTagCategory(id),
  }), [])

  const groupOps = useMemo<TagSectionOps>(() => ({
    renameTag: (name, newName) => api.renameGroupTag(name, newName),
    deleteTag: (name) => api.deleteGroupTag(name),
    assignTagToCategory: (name, catId) => api.assignGroupTagToCategory(name, catId),
    createCategory: (name) => api.createGroupTagCategory(name),
    renameCategory: (id, name) => api.renameGroupTagCategory(id, name),
    deleteCategory: (id) => api.deleteGroupTagCategory(id),
  }), [])

  function handleSelectResource(key: string, multiToggle: boolean) {
    if (multiToggle && tagSelection?.scope === 'resource') {
      const current = tagSelection.tagIds
      const next = current.includes(key) ? current.filter((id) => id !== key) : [...current, key]
      setTagSelection(next.length > 0 ? { scope: 'resource', tagIds: next } : null)
    } else {
      setTagSelection({ scope: 'resource', tagIds: [key] })
    }
  }
  function handleSelectProject(key: string, _multiToggle: boolean) { setTagSelection({ scope: 'project', tagName: key }) }
  function handleSelectGroup(key: string, _multiToggle: boolean) { setTagSelection({ scope: 'group', tagName: key }) }

  const selectedScope: TagScope | null = tagSelection?.scope ?? null
  const detailTagName: string | null = tagSelection
    ? tagSelection.scope === 'resource'
      ? (selectedResourceTag?.name ?? null)
      : tagSelection.scope === 'project'
        ? tagSelection.tagName
        : tagSelection.tagName
    : null

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageBanner
        icon={<TagIcon size={16} color="var(--clr-text-muted)" />}
        title="All Tags"
        stats={[{ label: totalCount === 1 ? 'tag' : 'tags', value: totalCount }]}
        searchActive={searchActive}
        searchSlot={
          <ProjectSearchBar
            ref={searchBarRef}
            initialValue={searchInitialKey || searchBarState?.inputText || ''}
            initialChips={searchBarState?.chips}
            resourceTags={allTagsForSearch}
            onTermsChange={({ phrase, tag }) => setSearchTerms([...phrase, ...tag])}
            onStateChange={(chips, inputText) => setSearchBarState({ chips, inputText })}
            onDismiss={() => { setSearchActive(false); setSearchTerms([]); setSearchInitialKey(''); setSearchBarState(null) }}
            placeholder="Search tags and categories…"
          />
        }
        actions={
          <div className="flex items-center gap-1" data-no-page-ctx>
            <button
              onClick={() => setSortMode('usage')}
              title="Most used"
              className={`inline-flex items-center justify-center px-2 h-6 transition-colors ${sortMode === 'usage' ? 'text-gray-100 bg-gray-700/60' : 'text-gray-500 hover:text-gray-300'}`}
              style={{ borderRadius: 'var(--border-radius-sm)' }}
            >
              <svg width="12" height="10" viewBox="0 0 12 10" fill="currentColor" aria-hidden="true">
                <rect x="0" y="0" width="3" height="10" rx="0.5"/>
                <rect x="4.5" y="3" width="3" height="7" rx="0.5"/>
                <rect x="9" y="6" width="3" height="4" rx="0.5"/>
              </svg>
            </button>
            <button
              onClick={() => setSortMode('alpha')}
              title="A–Z"
              className={`text-xs px-2 h-6 inline-flex items-center transition-colors ${sortMode === 'alpha' ? 'text-gray-100 bg-gray-700/60' : 'text-gray-500 hover:text-gray-300'}`}
              style={{ borderRadius: 'var(--border-radius-sm)' }}
            >A–Z</button>
          </div>
        }
      />

      {/* Three-pane workspace */}
      <Group
        orientation="horizontal"
        defaultLayout={defaultPanelLayout}
        onLayoutChanged={(layout) => {
          try { localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(layout)) } catch {}
        }}
        className="flex-1 overflow-hidden"
      >
        {/* Pane 1 — Tag list (three sections) */}
        <Panel id="p1" minSize="180px" className="flex flex-col overflow-hidden">
          <div ref={p1Scroll.ref} onScroll={p1Scroll.onScroll} className="flex-1 min-h-0 [scrollbar-gutter:stable] overflow-y-auto flex flex-col px-3 py-3 gap-3">
          {/* Resource Tags section */}
          <TagSectionPanel
            ref={resPanelRef}
            scope="resource"
            title="Resource Tags"
            accentColor="var(--c-resource)"
            tags={resSectionTags}
            categories={resSectionCats}
            selectedKeys={tagSelection?.scope === 'resource' ? tagSelection.tagIds : []}
            searchTerms={activeTerms}
            sortMode={sortMode}
            onSelect={handleSelectResource}
            // Resource-tag mutations propagate through data events into the
            // shared catalog — no manual reload needed
            onChanged={() => {}}
            ops={resourceOps}
          />

          <div className="h-px bg-gray-700/40 flex-shrink-0" />

          {/* Project Tags section */}
          <TagSectionPanel
            ref={projPanelRef}
            scope="project"
            title="Project Tags"
            accentColor="var(--c-project)"
            tags={projSectionTags}
            categories={projSectionCats}
            selectedKeys={selectedProjectTagName ? [selectedProjectTagName] : []}
            searchTerms={activeTerms}
            sortMode={sortMode}
            onSelect={handleSelectProject}
            onChanged={() => {}}
            ops={projectOps}
          />

          <div className="h-px bg-gray-700/40 flex-shrink-0" />

          {/* Group Tags section */}
          <TagSectionPanel
            ref={grpPanelRef}
            scope="group"
            title="Group Tags"
            accentColor="var(--c-group)"
            tags={grpSectionTags}
            categories={grpSectionCats}
            selectedKeys={selectedGroupTagName ? [selectedGroupTagName] : []}
            searchTerms={activeTerms}
            sortMode={sortMode}
            onSelect={handleSelectGroup}
            onChanged={() => {}}
            ops={groupOps}
          />
          </div>
        </Panel>

        <Separator className="w-1 flex-none bg-gray-700/40 hover:bg-blue-500/30 transition-colors cursor-col-resize" />

        {/* Pane 2 — Tag detail */}
        <Panel id="p2" minSize="20%" className="[scrollbar-gutter:stable] flex flex-col">
          <TagDetailPane
            scope={selectedScope}
            tagName={detailTagName}
            resourceTag={selectedResourceTag}
            resourceCategories={resCategories}
            resourceStats={resourceTagStats}
            resourceTagMultiSelection={selectedResourceTags}
            multiResourceTagStats={multiTagStats}
            onDeselectResourceTag={handleDeselectResourceTag}
            projectTag={selectedProjectTag}
            projectCategories={projCategories}
            projectStats={projectTagStats}
            projectTagNestedTags={projectTagNestedTags}
            groupTag={selectedGroupTag}
            groupCategories={grpCategories}
            groupStats={groupTagStats}
            groupTagNestedTags={groupTagNestedTags}
            onNavigateToTag={navigateToTag}
            resourceTagFilter={resTagFilter}
            onResourceTagFilterChange={setResTagFilter}
          />
        </Panel>

        <Separator className="w-1 flex-none bg-gray-700/40 hover:bg-blue-500/30 transition-colors cursor-col-resize" />

        {/* Pane 3 — Results */}
        <Panel id="p3" minSize="160px" className="[scrollbar-gutter:stable] flex flex-col">
          <ResourceResultsPane
            scope={selectedScope}
            resourceStats={resourceTagStats}
            selectedResourceTagId={selectedResourceTagId}
            isMultiSelect={isMultiSelect}
            multiResourceTagStats={multiTagStats}
            projectStats={projectTagStats}
            selectedProjectTagName={selectedProjectTagName}
            groupStats={groupTagStats}
            selectedGroupTagName={selectedGroupTagName}
            searchTerms={activeTerms}
            filter={resTagFilter}
            onClearFilter={() => setResTagFilter(null)}
          />
        </Panel>
      </Group>
    </div>
  )
}
