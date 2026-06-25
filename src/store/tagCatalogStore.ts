import { useMemo } from 'react'
import { create } from 'zustand'
import { api } from '../utils/ipc'
import {
  registerEntityHandler,
  registerRehydrate,
  registerInvalidation,
  fetchWithRaceGuard,
} from '../utils/dataEvents'
import type { DataChange } from '../types/dataEvents'
import type { Tag, TagCategory, TagWithCountAndCategory } from '../types'

// Shared resource-tag catalog: the single live source for tag names, counts,
// and categories across All Tags, Home/search autocomplete, and TagInput
// suggestions. Kept warm by initDataEvents (rehydrate warm-up), patched from
// tag/tagCategory events, and count-refreshed on resource-affecting batches.
// Subsumes the old tagStore (tags-in-use = useTagsInUse selector below).

interface TagCatalogStore {
  tags: TagWithCountAndCategory[]
  categories: TagCategory[]
  /** False until the first catalog fetch lands — consumers must not prune
      selections against an empty not-yet-loaded catalog. */
  loaded: boolean
  fetchCatalog: () => Promise<void>
}

function sortByName<T extends { name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name))
}

function sortCategories(cats: TagCategory[]): TagCategory[] {
  return [...cats].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
}

export const useTagCatalogStore = create<TagCatalogStore>((set) => ({
  tags: [],
  categories: [],
  loaded: false,

  fetchCatalog: () =>
    fetchWithRaceGuard(
      ['tag', 'tagCategory', 'resource'],
      async () => {
        const [tags, categories] = await Promise.all([
          api.getAllTagsWithCategories(),
          api.getAllTagCategories(),
        ])
        return { tags, categories }
      },
      (result) => set({ ...result, loaded: true }),
    ),
}))

function refetch(): void {
  void useTagCatalogStore.getState().fetchCatalog()
}

function applyTagChange(change: DataChange): void {
  if (change.bulk || (change.op !== 'deleted' && !change.records)) {
    // ids-only updated (e.g. assignTagToCategory) or bulk degradation —
    // record content unknown, refresh instead of patching
    refetch()
    return
  }
  useTagCatalogStore.setState((s) => {
    if (change.op === 'deleted') {
      const ids = new Set(change.ids ?? [])
      return { tags: s.tags.filter((t) => !ids.has(t.id)) }
    }
    const records = change.records as Array<Partial<TagWithCountAndCategory> & { id: string }>
    let tags = s.tags
    for (const rec of records) {
      const existing = tags.find((t) => t.id === rec.id)
      tags = existing
        ? tags.map((t) => (t.id === rec.id ? { ...t, ...rec } : t))
        : [...tags, { count: 0, categoryId: null, name: '', ...rec } as TagWithCountAndCategory]
    }
    return { tags: sortByName(tags) }
  })
}

function applyCategoryChange(change: DataChange): void {
  if (change.bulk || (change.op !== 'deleted' && !change.records)) {
    // rename/reorder emit ids-only — refresh
    refetch()
    return
  }
  useTagCatalogStore.setState((s) => {
    if (change.op === 'deleted') {
      const ids = new Set(change.ids ?? [])
      return {
        categories: s.categories.filter((c) => !ids.has(c.id)),
        // mirror the schema's ON DELETE SET NULL on tags.category_id
        tags: s.tags.map((t) => (t.categoryId && ids.has(t.categoryId) ? { ...t, categoryId: null } : t)),
      }
    }
    const records = change.records as TagCategory[]
    let categories = s.categories
    for (const rec of records) {
      categories = categories.some((c) => c.id === rec.id)
        ? categories.map((c) => (c.id === rec.id ? { ...c, ...rec } : c))
        : [...categories, rec]
    }
    return { categories: sortCategories(categories) }
  })
}

registerEntityHandler('tag', applyTagChange)
registerEntityHandler('tagCategory', applyCategoryChange)
registerRehydrate(refetch)
// Counts are aggregates over resource_tags — refresh once per
// resource-affecting batch (patching counts from payloads is not reliable)
registerInvalidation(['resource'], refetch)

/** Tags referenced by at least one resource — the old tagStore contract. */
export function useTagsInUse(): Tag[] {
  const tags = useTagCatalogStore((s) => s.tags)
  return useMemo(
    () => tags.filter((t) => t.count > 0).map((t) => ({ id: t.id, name: t.name })),
    [tags],
  )
}
