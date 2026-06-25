import React, { useEffect, useRef, useState, useMemo } from 'react'
import { api } from '../utils/ipc'
import { useProjectContextMenu } from '../hooks/useProjectContextMenu'
import { useUIStore } from '../store/uiStore'
import { useProjectStore } from '../store/projectStore'
import { useResourceStore } from '../store/resourceStore'
import { useTagsInUse, useTagCatalogStore } from '../store/tagCatalogStore'
import { useLabelTagStore } from '../store/labelTagStore'
import { useGroupStore } from '../store/groupStore'
import { useTypeStore } from '../store/typeStore'
import { ProjectCard } from '../components/projects/ProjectCard'
import { ResourceCard } from '../components/resources/ResourceCard'
import { CountBadge } from '../components/common/CountBadge'
import { CollapsePanel } from '../components/common/CollapsePanel'
import { ChevronIcon } from '../components/common/Icon'
import { PageBanner } from '../components/common/PageBanner'
import { matchesSearchTerm, findFieldMatchReason, findAllMatchedFieldKeys } from '../utils/searchUtils'
import type { FieldMatchReason } from '../utils/searchUtils'
import type { Resource, Project, GroupRecord, TagCategory } from '../types'
import { ProjectSearchBar, type ProjectSearchBarHandle, type SearchTerms } from '../components/search/ProjectSearchBar'

export function SearchPage() {
  const {
    setActivePage, selectResource, toggleProjectFavourite: _togFav,
    setActiveGroupId, deletedResourceIds, modalStack,
  } = useUIStore()
  const { projects, toggleProjectFavourite } = useProjectStore()
  const { handleProjectContextMenu, projectMenuNode } = useProjectContextMenu()
  const { resourcesByProject, fetchByProject } = useResourceStore()
  const tags = useTagsInUse()
  const { types } = useTypeStore()

  const groups = useGroupStore((s) => s.groups)
  const tagCategories = useTagCatalogStore((s) => s.categories)
  const projectTagEntries = useLabelTagStore((s) => s.projectTags)
  const allProjectTagNames = useMemo(() => projectTagEntries.map((t) => t.name), [projectTagEntries])

  const [searchTerms, setSearchTerms] = useState<SearchTerms>({ phrase: [], tag: [] })
  const [debouncedTerms, setDebouncedTerms] = useState<SearchTerms>({ phrase: [], tag: [] })
  const searchBarRef = useRef<ProjectSearchBarHandle>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const modalStackRef = useRef(modalStack)
  modalStackRef.current = modalStack


  const projectIds = projects.map((p) => p.id).join(',')
  useEffect(() => {
    for (const p of projects) fetchByProject(p.id)
  }, [projectIds])

  // 150ms debounce
  const searchTermsKey = [...searchTerms.phrase, '|', ...searchTerms.tag].join('\x00')
  useEffect(() => {
    const id = setTimeout(() => setDebouncedTerms(searchTerms), 150)
    return () => clearTimeout(id)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTermsKey])

  // Focus search bar on mount
  useEffect(() => {
    setTimeout(() => searchBarRef.current?.focus(), 50)
  }, [])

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

  const isFilterActive = debouncedTerms.phrase.length > 0 || debouncedTerms.tag.length > 0
  const activeTerms = useMemo(
    () => [...debouncedTerms.phrase, ...debouncedTerms.tag].map((t) => t.trim().toLowerCase()).filter(Boolean),
    [debouncedTerms],
  )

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

  const matchingProjects = useMemo(() => {
    if (!isFilterActive) return []
    return projects.filter((p) => {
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
    }).sort((a, b) => a.name.localeCompare(b.name))
  }, [isFilterActive, debouncedTerms, projects])

  const matchingResources = useMemo(() => {
    if (!isFilterActive) return []
    const all = Object.values(resourcesByProject).flat().filter((r) => !deletedResourceIds.includes(r.id))
    return all.filter((r) => {
      for (const term of debouncedTerms.phrase) {
        if (!matchesSearchTerm(r, term, types)) return false
      }
      for (const term of debouncedTerms.tag) {
        if (!r.tags.some((t) => t.name.toLowerCase().includes(term))) return false
      }
      return true
    }).sort((a, b) => a.name.localeCompare(b.name))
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

  const projectMap = useMemo(() => Object.fromEntries(projects.map((p) => [p.id, p])), [projects])

  const hasResults =
    matchingGroups.length > 0 || matchingProjects.length > 0 ||
    matchingResources.length > 0 || matchingCategories.length > 0

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {projectMenuNode}
      <PageBanner title="Search" stats={[]} />

      <div className="px-4 py-3 border-b border-gray-700/60 flex-shrink-0">
        <ProjectSearchBar
          ref={searchBarRef}
          initialValue=""
          resourceTags={allTagSuggestions}
          onTermsChange={setSearchTerms}
          onDismiss={() => setSearchTerms({ phrase: [], tag: [] })}
          placeholder="Search everything: projects, resources, groups, tags, categories…"
          hideDismiss
        />
      </div>

      <div className="flex-1 overflow-y-auto [scrollbar-gutter:stable] px-6 py-4 flex flex-col gap-5">
        {!isFilterActive && (
          <p className="text-sm text-gray-500 mt-8 text-center">
            Search across all projects, resources, groups, tags and categories.
          </p>
        )}

        {isFilterActive && !hasResults && (
          <p className="text-sm text-gray-500 mt-8 text-center">
            No results for "{activeTerms.join(' ')}"
          </p>
        )}

        {isFilterActive && hasResults && (
          <>
            {matchingGroups.length > 0 && (
              <SearchSection title="Groups" count={matchingGroups.length}>
                <div className="flex flex-wrap gap-3">
                  {matchingGroups.map((g) => {
                    const groupProjects = projects.filter((p) => p.groupName === g.name)
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => { setActiveGroupId(g.id); setActivePage('home') }}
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
                              <span key={t} className="text-micro px-1 py-px text-blue-300 bg-blue-900/30 border border-blue-700/40" style={{ borderRadius: 'var(--border-radius-sm)' }}>{t}</span>
                            ))}
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>
              </SearchSection>
            )}

            {matchingProjects.length > 0 && (
              <SearchSection title="Projects" count={matchingProjects.length}>
                <div className="flex flex-wrap gap-3">
                  {matchingProjects.map((p) => (
                    <ProjectCard
                      key={p.id}
                      project={p}
                      onNavigate={() => setActivePage({ type: 'project', projectId: p.id })}
                      onToggleFavourite={() => toggleProjectFavourite(p.id)}
                      onContextMenu={(e) => handleProjectContextMenu(e, p.id)}
                    />
                  ))}
                </div>
              </SearchSection>
            )}

            {matchingResources.length > 0 && (
              <SearchSection title="Resources" count={matchingResources.length}>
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
              </SearchSection>
            )}

            {matchingCategories.length > 0 && (
              <SearchSection title="Tag Categories" count={matchingCategories.length}>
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
              </SearchSection>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function SearchSection({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  return (
    <div>
      <button
        className="w-full flex items-center gap-2 mb-1 text-left"
        onClick={() => setCollapsed((c) => !c)}
      >
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider flex-1">{title}</span>
        <CountBadge count={count} />
        <ChevronIcon size={10} direction={collapsed ? 'right' : 'down'} />
      </button>
      <div className="h-px bg-gray-700/60 mb-2" />
      <CollapsePanel open={!collapsed}>
        {children}
      </CollapsePanel>
    </div>
  )
}
