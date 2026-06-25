import React, { useState, useRef, useEffect, useMemo, useImperativeHandle, forwardRef } from 'react'
import { ChevronIcon } from '../common/Icon'
import { CountBadge } from '../common/CountBadge'
import { CollapsePanel } from '../common/CollapsePanel'
import { ConfirmDialog } from '../common/ConfirmDialog'
import { useContextMenu, type MenuItemDef } from '../common/ContextMenu'
import { usePreservedState, hasPreservedState } from '../../hooks/usePreservedPageState'
import type { TagScope } from '../../types'

export interface SectionTag {
  key: string    // tagId for resource, tagName for project/group
  name: string
  count: number
  categoryId: string | null
}

export interface SectionCategory {
  id: string
  name: string
  sortOrder: number
  createdAt: number
}

export interface TagSectionOps {
  renameTag: (key: string, newName: string) => Promise<void>
  deleteTag: (key: string) => Promise<void>
  assignTagToCategory: (key: string, categoryId: string | null) => Promise<void>
  createCategory: (name: string) => Promise<SectionCategory>
  renameCategory: (id: string, name: string) => Promise<void>
  deleteCategory: (id: string) => Promise<void>
}

export interface TagSectionPanelHandle {
  reveal: (key: string) => void
}

interface Props {
  scope: TagScope
  title: string
  accentColor: string
  tags: SectionTag[]
  categories: SectionCategory[]
  selectedKeys: string[]
  searchTerms: string[]
  sortMode: 'usage' | 'alpha'
  onSelect: (key: string, multiToggle: boolean) => void
  onChanged: () => void
  ops: TagSectionOps
}

function normalizeTagName(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, '-').slice(0, 32)
}

export const TagSectionPanel = forwardRef<TagSectionPanelHandle, Props>(function TagSectionPanel({
  scope,
  title,
  accentColor,
  tags,
  categories,
  selectedKeys,
  searchTerms,
  sortMode,
  onSelect,
  onChanged,
  ops,
}: Props, ref) {
  const { openMenu, menuNode } = useContextMenu()

  const sectionKey = `allTags:section:${scope}`
  const [collapsed, setCollapsed] = usePreservedState(`${sectionKey}:collapsed`, true)
  const [collapsedCategoryIds, setCollapsedCategoryIds] = usePreservedState<Set<string>>(`${sectionKey}:collapsedCats`, () => new Set())
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(null)
  const [renamingCategoryValue, setRenamingCategoryValue] = useState('')
  const [renamingCategoryError, setRenamingCategoryError] = useState('')
  const [deletingCategory, setDeletingCategory] = useState<SectionCategory | null>(null)
  const [renaming, setRenaming] = useState<{ key: string; value: string } | null>(null)
  const [renameError, setRenameError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<SectionTag | null>(null)
  const [dragSourceKey, setDragSourceKey] = useState<string | null>(null)
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null)

  const preDragCollapsedRef = useRef<Set<string> | null>(null)
  const preSearchCollapsedRef = useRef<Set<string> | null>(null)
  const preSearchSectionCollapsedRef = useRef<boolean | null>(null)
  const wasSearchingRef = useRef(false)
  const collapsedCategoryIdsRef = useRef(collapsedCategoryIds)
  collapsedCategoryIdsRef.current = collapsedCategoryIds
  const collapsedRef = useRef(collapsed)
  collapsedRef.current = collapsed
  // When collapse state was restored from the session cache, skip the
  // first-load "collapse every category" initialization below
  const categoriesInitializedRef = useRef(hasPreservedState(`${sectionKey}:collapsedCats`))
  const isNewCategoryRef = useRef(false)
  const categoriesRef = useRef(categories)
  categoriesRef.current = categories
  const tagsRef = useRef(tags)
  tagsRef.current = tags
  const renameTagInputRef = useRef<HTMLInputElement>(null)
  const categoryRenameInputRef = useRef<HTMLInputElement>(null)
  const pendingScrollKeyRef = useRef<string | null>(null)

  useImperativeHandle(ref, () => ({
    reveal: (key: string) => {
      pendingScrollKeyRef.current = key
      setCollapsed(false)
      const tag = tagsRef.current.find((t) => t.key === key)
      const catId = tag?.categoryId ?? 'uncategorized'
      setCollapsedCategoryIds((prev) => {
        const next = new Set(prev)
        next.delete(catId)
        return next
      })
      // Scroll after collapse animation (220ms)
      setTimeout(() => {
        const escaped = CSS.escape(key)
        const el = document.querySelector(`[data-tag-key="${escaped}"]`)
        el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }, 260)
    },
  }), [])

  useEffect(() => {
    if (renaming) renameTagInputRef.current?.focus()
  }, [renaming?.key])

  useEffect(() => {
    if (renamingCategoryId) setTimeout(() => categoryRenameInputRef.current?.focus(), 0)
  }, [renamingCategoryId])

  useEffect(() => {
    if (!categoriesInitializedRef.current && categories.length > 0) {
      categoriesInitializedRef.current = true
      setCollapsedCategoryIds(new Set([...categories.map((c) => c.id), 'uncategorized']))
    }
  }, [categories])

  const activeTerms = searchTerms.map((t) => t.trim().toLowerCase()).filter(Boolean)
  const isSearching = activeTerms.length > 0

  useEffect(() => {
    if (isSearching && !wasSearchingRef.current) {
      preSearchCollapsedRef.current = new Set(collapsedCategoryIdsRef.current)
      preSearchSectionCollapsedRef.current = collapsedRef.current
      setCollapsedCategoryIds(new Set())
      setCollapsed(false)
      wasSearchingRef.current = true
    } else if (!isSearching && wasSearchingRef.current) {
      if (preSearchCollapsedRef.current !== null) {
        setCollapsedCategoryIds(preSearchCollapsedRef.current)
        preSearchCollapsedRef.current = null
      }
      if (preSearchSectionCollapsedRef.current !== null) {
        setCollapsed(preSearchSectionCollapsedRef.current)
        preSearchSectionCollapsedRef.current = null
      }
      wasSearchingRef.current = false
    }
  }, [isSearching])

  const categoryGroups = useMemo(() => {
    type Group = { category: SectionCategory | null; tags: SectionTag[] }
    const result: Group[] = []

    function sortTags(arr: SectionTag[]): SectionTag[] {
      if (sortMode === 'usage') return [...arr].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      return [...arr].sort((a, b) => a.name.localeCompare(b.name))
    }

    for (const cat of categories) {
      const catTags = tags.filter((t) => t.categoryId === cat.id)
      if (activeTerms.length === 0) {
        result.push({ category: cat, tags: sortTags(catTags) })
      } else {
        const catMatches = activeTerms.every((term) => cat.name.toLowerCase().includes(term))
        const matchingTags = catTags.filter((t) => activeTerms.every((term) => t.name.toLowerCase().includes(term)))
        if (catMatches || matchingTags.length > 0) {
          result.push({ category: cat, tags: sortTags(catMatches ? catTags : matchingTags) })
        }
      }
    }

    const uncatTags = tags.filter((t) => !t.categoryId)
    if (activeTerms.length === 0) {
      if (uncatTags.length > 0 || categories.length === 0) result.push({ category: null, tags: sortTags(uncatTags) })
    } else {
      const visibleUncat = uncatTags.filter((t) => activeTerms.every((term) => t.name.toLowerCase().includes(term)))
      if (visibleUncat.length > 0) result.push({ category: null, tags: sortTags(visibleUncat) })
    }

    return result
  }, [categories, tags, activeTerms, sortMode])

  const showUncategorizedDropZone = dragSourceKey !== null && !categoryGroups.some((g) => g.category === null)

  const totalCount = activeTerms.length > 0
    ? categoryGroups.reduce((sum, g) => sum + g.tags.length, 0)
    : tags.length

  function toggleCategoryCollapse(id: string) {
    setCollapsedCategoryIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function createNewCategory() {
    let name = 'New Category'
    let i = 2
    while (categoriesRef.current.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      name = `New Category (${i++})`
    }
    const newCat = await ops.createCategory(name)
    await onChanged()
    isNewCategoryRef.current = true
    setRenamingCategoryId(newCat.id)
    setRenamingCategoryValue(newCat.name)
    setRenamingCategoryError('')
  }

  function cancelRenameCategory() {
    if (isNewCategoryRef.current && renamingCategoryId) {
      ops.deleteCategory(renamingCategoryId).then(onChanged)
    }
    isNewCategoryRef.current = false
    setRenamingCategoryId(null)
    setRenamingCategoryValue('')
    setRenamingCategoryError('')
  }

  async function confirmRenameCategory() {
    if (!renamingCategoryId) return
    const trimmed = renamingCategoryValue.trim()
    if (!trimmed) { setRenamingCategoryError('Name cannot be empty.'); return }
    if (categoriesRef.current.some((c) => c.id !== renamingCategoryId && c.name.toLowerCase() === trimmed.toLowerCase())) {
      setRenamingCategoryError('A category with that name already exists.')
      return
    }
    await ops.renameCategory(renamingCategoryId, trimmed)
    isNewCategoryRef.current = false
    setRenamingCategoryId(null)
    setRenamingCategoryValue('')
    onChanged()
  }

  async function confirmDeleteCategory() {
    if (!deletingCategory) return
    await ops.deleteCategory(deletingCategory.id)
    setDeletingCategory(null)
    onChanged()
  }

  async function confirmRenameTag() {
    if (!renaming) return
    const newName = normalizeTagName(renaming.value)
    if (!newName) { setRenameError('Name cannot be empty.'); return }
    if (tagsRef.current.some((t) => t.key !== renaming.key && t.name === newName)) {
      setRenameError('A tag with that name already exists.')
      return
    }
    await ops.renameTag(renaming.key, newName)
    setRenaming(null)
    setRenameError('')
    onChanged()
  }

  async function confirmDeleteTag() {
    if (!deleteTarget) return
    await ops.deleteTag(deleteTarget.key)
    setDeleteTarget(null)
    onChanged()
  }

  async function handleDrop(targetCategoryId: string | null) {
    if (!dragSourceKey) return
    await ops.assignTagToCategory(dragSourceKey, targetCategoryId)
    setDragSourceKey(null)
    setDragOverCategoryId(null)
    onChanged()
  }

  function renderCategorySection(category: SectionCategory | null, sectionTags: SectionTag[], isDragOver: boolean) {
    const catId = category?.id ?? 'uncategorized'
    const catName = category?.name ?? 'Uncategorized'
    const isCollapsed = collapsedCategoryIds.has(catId)
    const isRenamingCategory = renamingCategoryId === category?.id && category !== null

    return (
      <div
        key={catId}
        className={`transition-all ${isDragOver ? 'outline outline-1 outline-blue-500/60' : ''}`}
        style={{ borderRadius: 'var(--border-radius-md)', padding: isDragOver ? '2px' : undefined }}
        onDragOver={(e) => { e.preventDefault(); setDragOverCategoryId(catId) }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverCategoryId(null)
        }}
        onDrop={(e) => { e.preventDefault(); void handleDrop(category?.id ?? null) }}
      >
        <button
          className="w-full flex items-center gap-2 mb-1 px-2 py-1 text-left overflow-hidden hover:bg-gray-700/20 transition-colors"
          style={{ borderRadius: 'var(--border-radius-sm)' }}
          onClick={() => toggleCategoryCollapse(catId)}
          onContextMenu={(e) => {
            if (!category) return
            e.preventDefault()
            e.stopPropagation()
            openMenu(e, [
              { kind: 'action', label: 'Rename category', onClick: () => {
                isNewCategoryRef.current = false
                setRenamingCategoryId(category.id)
                setRenamingCategoryValue(category.name)
                setRenamingCategoryError('')
              }},
              { kind: 'separator' },
              { kind: 'action', label: `Delete ${category.name}`, danger: true, onClick: () => setDeletingCategory(category) },
            ])
          }}
        >
          {isRenamingCategory ? (
            <div className="flex-1 flex flex-col gap-0.5" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2">
                <input
                  ref={categoryRenameInputRef}
                  value={renamingCategoryValue}
                  onChange={(e) => { setRenamingCategoryValue(e.target.value); setRenamingCategoryError('') }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); void confirmRenameCategory() }
                    if (e.key === 'Escape') { e.preventDefault(); cancelRenameCategory() }
                  }}
                  onBlur={() => {
                    const trimmed = renamingCategoryValue.trim()
                    if (!trimmed) { cancelRenameCategory(); return }
                    const isDuplicate = categoriesRef.current.some(
                      (c) => c.id !== renamingCategoryId && c.name.toLowerCase() === trimmed.toLowerCase()
                    )
                    if (isDuplicate) { cancelRenameCategory(); return }
                    void confirmRenameCategory()
                  }}
                  className="bg-gray-700 border border-blue-500 text-sm text-gray-100 px-2 py-0.5 w-48 focus:outline-none"
                  maxLength={64}
                />
                <button onClick={() => void confirmRenameCategory()} className="text-xs text-green-400 hover:text-green-300 px-2 py-0.5 border border-green-600 hover:border-green-400">✓</button>
                <button onClick={cancelRenameCategory} className="text-xs text-gray-400 hover:text-gray-200 px-2 py-0.5 border border-gray-600 hover:border-gray-400">✕</button>
              </div>
              {renamingCategoryError && <span className="text-xs text-red-400">{renamingCategoryError}</span>}
            </div>
          ) : (
            <span className="flex items-center gap-1 flex-1 min-w-0 overflow-hidden">
              <span
                className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider truncate"
                style={{ minWidth: '3ch' }}
                title={catName}
              >{catName}</span>
              <span className="flex-shrink-0 select-none flex items-center">
                <ChevronIcon size={9} direction={isCollapsed ? 'right' : 'down'} />
              </span>
            </span>
          )}

          {!isRenamingCategory && sectionTags.length > 0 && <CountBadge count={sectionTags.length} variant="muted" />}
        </button>

        <CollapsePanel open={!isCollapsed}>
          <div className="flex flex-col">
            {sectionTags.map((tag) => {
              const isRenamingTag = renaming?.key === tag.key
              return (
                <div
                  key={tag.key}
                  data-tag-key={tag.key}
                  className={`relative flex items-center gap-3 pl-5 pr-3 py-1.5 transition-colors ${
                    selectedKeys.includes(tag.key) ? '' : 'hover:bg-gray-700/40'
                  } ${dragSourceKey === tag.key ? 'opacity-40' : ''} ${!isRenamingTag ? 'cursor-pointer' : ''}`}
                  style={selectedKeys.includes(tag.key) ? { background: `color-mix(in srgb, ${accentColor} 16%, transparent)` } : undefined}
                  draggable={!isRenamingTag}
                  onClick={(e) => { if (!isRenamingTag) onSelect(tag.key, e.ctrlKey || e.metaKey) }}
                  onDragStart={(e) => {
                    if (e.ctrlKey || e.metaKey) { e.preventDefault(); return }
                    preDragCollapsedRef.current = new Set(collapsedCategoryIds)
                    setCollapsedCategoryIds(new Set([...categoriesRef.current.map((c) => c.id), 'uncategorized']))
                    setDragSourceKey(tag.key)
                  }}
                  onDragEnd={() => {
                    setDragSourceKey(null)
                    setDragOverCategoryId(null)
                    if (preDragCollapsedRef.current !== null) {
                      setCollapsedCategoryIds(preDragCollapsedRef.current)
                      preDragCollapsedRef.current = null
                    }
                  }}
                  onContextMenu={(e) => {
                    if (isRenamingTag) return
                    e.preventDefault()
                    e.stopPropagation()
                    const moveItems: MenuItemDef[] = [
                      ...categoriesRef.current.map((cat) => ({
                        kind: 'action' as const,
                        label: cat.name,
                        onClick: () => { void ops.assignTagToCategory(tag.key, cat.id).then(onChanged) },
                      })),
                      ...(categoriesRef.current.length > 0 ? [{ kind: 'separator' as const }] : []),
                      { kind: 'action' as const, label: 'Uncategorized', onClick: () => { void ops.assignTagToCategory(tag.key, null).then(onChanged) } },
                    ]
                    openMenu(e, [
                      { kind: 'submenu', label: 'Move to category', items: moveItems },
                      { kind: 'separator' },
                      { kind: 'action', label: 'Rename', onClick: () => { setRenaming({ key: tag.key, value: tag.name }); setRenameError('') } },
                      { kind: 'action', label: 'Delete', danger: true, onClick: () => setDeleteTarget(tag) },
                    ])
                  }}
                >
                  {selectedKeys.includes(tag.key) && (
                    <span aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: accentColor }} />
                  )}
                  {isRenamingTag ? (
                    <div className="flex-1 flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <input
                          ref={renameTagInputRef}
                          value={renaming.value}
                          onChange={(e) => { setRenaming({ ...renaming, value: e.target.value }); setRenameError('') }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { e.preventDefault(); void confirmRenameTag() }
                            if (e.key === 'Escape') { setRenaming(null); setRenameError('') }
                          }}
                          onBlur={(e) => {
                            if (e.relatedTarget && (e.relatedTarget as HTMLElement).closest('[data-tag-rename-controls]')) return
                            setRenaming(null)
                            setRenameError('')
                          }}
                          className="bg-gray-700 border border-blue-500 text-sm text-gray-100 px-2 py-1 w-48 focus:outline-none"
                          maxLength={32}
                        />
                        <div data-tag-rename-controls className="flex items-center gap-1">
                          <button onMouseDown={(e) => e.preventDefault()} onClick={() => void confirmRenameTag()} className="text-xs text-green-400 hover:text-green-300 px-2 py-1 border border-green-600 hover:border-green-400">✓</button>
                          <button onMouseDown={(e) => e.preventDefault()} onClick={() => { setRenaming(null); setRenameError('') }} className="text-xs text-red-400 hover:text-red-300 px-2 py-1 border border-red-700 hover:border-red-500">✕</button>
                        </div>
                      </div>
                      {renameError && <span className="text-xs text-red-400">{renameError}</span>}
                    </div>
                  ) : (
                    <button
                      className="flex-1 flex items-center justify-between text-left gap-2 overflow-hidden"
                      tabIndex={-1}
                    >
                      <span
                        className={`truncate text-sm font-mono${selectedKeys.includes(tag.key) ? ' font-semibold' : ''}`}
                        style={{ minWidth: '4ch', color: selectedKeys.includes(tag.key) ? 'var(--clr-text-primary)' : `color-mix(in srgb, ${accentColor} var(--chip-text-mix, 30%), var(--clr-text-primary))` }}
                        title={`#${tag.name}`}
                      >#{tag.name}</span>
                      {selectedKeys.includes(tag.key) ? (
                        <CountBadge
                          count={tag.count}
                          style={{
                            color: `color-mix(in srgb, ${accentColor} var(--chip-text-mix, 30%), var(--clr-text-primary))`,
                            backgroundColor: `color-mix(in srgb, ${accentColor} 20%, transparent)`,
                            border: 'none',
                          }}
                        />
                      ) : (
                        <CountBadge count={tag.count} variant="muted" />
                      )}
                    </button>
                  )}
                </div>
              )
            })}
            {sectionTags.length === 0 && (
              <p className="text-xs text-gray-600 px-3 py-2 italic truncate" style={{ minWidth: '3ch' }} title="No tags in this category.">No tags in this category.</p>
            )}
          </div>
        </CollapsePanel>
      </div>
    )
  }

  return (
    <>
      {menuNode}

      {/* Main section header */}
      <div
        className="flex items-center gap-2 px-2 py-2 cursor-pointer select-none"
        style={{ borderRadius: 'var(--border-radius-sm)' }}
        onClick={() => setCollapsed((v) => !v)}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          openMenu(e, [
            { kind: 'action', label: 'New category', onClick: () => { void createNewCategory() } },
          ])
        }}
      >
        <span
          className="w-2 h-2 rounded-full flex-shrink-0"
          style={{ backgroundColor: accentColor }}
        />
        <span className="flex items-center gap-1 flex-1 min-w-0 overflow-hidden">
          <span
            className="text-[10px] font-bold uppercase tracking-widest truncate"
            style={{ minWidth: '4ch', color: `color-mix(in srgb, ${accentColor} var(--chip-text-mix, 30%), var(--clr-text-primary))` }}
            title={title}
          >{title}</span>
          <span className="flex-shrink-0">
            <ChevronIcon size={9} direction={collapsed ? 'right' : 'down'} color="var(--clr-text-muted)" />
          </span>
        </span>
        <CountBadge count={totalCount} variant="muted" />
      </div>

      <CollapsePanel open={!collapsed}>
        <div className="flex flex-col pl-2 pr-1 pb-2 gap-0.5">
          {categoryGroups.length === 0 && !showUncategorizedDropZone && (
            <p className="text-xs text-gray-600 px-3 py-1 italic">
              {tags.length === 0 ? 'No tags yet.' : 'No tags match your search.'}
            </p>
          )}

          {categoryGroups.map((group) =>
            renderCategorySection(
              group.category,
              group.tags,
              dragOverCategoryId === (group.category?.id ?? 'uncategorized'),
            )
          )}

          {showUncategorizedDropZone && renderCategorySection(null, [], dragOverCategoryId === 'uncategorized')}
        </div>
      </CollapsePanel>

      {deleteTarget && (
        <ConfirmDialog
          title={`Delete tag #${deleteTarget.name}`}
          message={`It will be removed from ${deleteTarget.count} ${deleteTarget.count === 1 ? 'item' : 'items'}.`}
          confirmLabel="Delete"
          onConfirm={() => void confirmDeleteTag()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      {deletingCategory && (
        <ConfirmDialog
          title={`Delete ${deletingCategory.name}?`}
          message="Tags in this category will become uncategorized."
          confirmLabel="Delete"
          onConfirm={() => void confirmDeleteCategory()}
          onCancel={() => setDeletingCategory(null)}
        />
      )}
    </>
  )
})
