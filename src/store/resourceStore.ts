import { create } from 'zustand'
import { api } from '../utils/ipc'
import { registerEntityHandler } from '../utils/dataEvents'
import type { DataChange } from '../types/dataEvents'
import type { Resource, CreateResourceInput, UpdateResourceInput } from '../types'

interface ResourceStore {
  resourcesByProject: Record<string, Resource[]>
  fetchByProject: (projectId: string) => Promise<void>
  createResource: (data: CreateResourceInput) => Promise<Resource>
  updateResource: (id: string, data: UpdateResourceInput) => Promise<Resource>
  deleteResource: (id: string) => Promise<void>
  removeFromStore: (id: string) => void
  removeResourcesByType: (typeId: string) => void
  togglePin: (id: string) => Promise<Resource>
  toggleFavourite: (id: string) => Promise<Resource>
  patchResource: (resource: Resource) => void
  reorderResources: (projectId: string, typeId: string, orderedIds: string[]) => Promise<void>
}

function applyResourcePatch(
  state: Record<string, Resource[]>,
  id: string,
  resource: Resource,
): Record<string, Resource[]> {
  const updated: Record<string, Resource[]> = {}
  for (const [pid, resources] of Object.entries(state)) {
    updated[pid] = resources.map((r) => (r.id === id ? resource : r))
  }
  return updated
}

export const useResourceStore = create<ResourceStore>((set) => ({
  resourcesByProject: {},

  fetchByProject: async (projectId) => {
    const resources = await api.getResourcesByProject(projectId)
    set((s) => ({ resourcesByProject: { ...s.resourcesByProject, [projectId]: resources } }))
  },

  createResource: async (data) => {
    const resource = await api.createResource(data)
    set((s) => ({
      resourcesByProject: {
        ...s.resourcesByProject,
        [data.projectId]: [...(s.resourcesByProject[data.projectId] ?? []), resource],
      },
    }))
    return resource
  },

  updateResource: async (id, data) => {
    const resource = await api.updateResource(id, data)
    set((s) => ({ resourcesByProject: applyResourcePatch(s.resourcesByProject, id, resource) }))
    return resource
  },

  deleteResource: async (id) => {
    await api.deleteResource(id)
    set((s) => {
      const updated: Record<string, Resource[]> = {}
      for (const [pid, resources] of Object.entries(s.resourcesByProject)) {
        updated[pid] = resources.filter((r) => r.id !== id)
      }
      return { resourcesByProject: updated }
    })
  },

  removeFromStore: (id) => {
    set((s) => {
      const updated: Record<string, Resource[]> = {}
      for (const [pid, resources] of Object.entries(s.resourcesByProject)) {
        updated[pid] = resources.filter((r) => r.id !== id)
      }
      return { resourcesByProject: updated }
    })
  },

  removeResourcesByType: (typeId) => {
    set((s) => {
      const updated: Record<string, Resource[]> = {}
      for (const [pid, resources] of Object.entries(s.resourcesByProject)) {
        updated[pid] = resources.filter((r) => r.type !== typeId)
      }
      return { resourcesByProject: updated }
    })
  },

  togglePin: async (id) => {
    const resource = await api.togglePin(id)
    set((s) => ({ resourcesByProject: applyResourcePatch(s.resourcesByProject, id, resource) }))
    return resource
  },

  toggleFavourite: async (id) => {
    const resource = await api.toggleFavourite(id)
    set((s) => ({ resourcesByProject: applyResourcePatch(s.resourcesByProject, id, resource) }))
    return resource
  },

  patchResource: (resource) => {
    set((s) => ({ resourcesByProject: applyResourcePatch(s.resourcesByProject, resource.id, resource) }))
  },

  reorderResources: async (projectId, typeId, orderedIds) => {
    // Optimistic: reorder the type's items within the flat project array
    set((s) => {
      const resources = s.resourcesByProject[projectId] ?? []
      const idToIdx = new Map(orderedIds.map((id, i) => [id, i]))
      const typeItems = resources
        .filter((r) => r.type === typeId)
        .sort((a, b) => (idToIdx.get(a.id) ?? 0) - (idToIdx.get(b.id) ?? 0))
      const otherItems = resources.filter((r) => r.type !== typeId)
      return {
        resourcesByProject: {
          ...s.resourcesByProject,
          [projectId]: [...otherItems, ...typeItems],
        },
      }
    })
    await api.reorderResources(projectId, typeId, orderedIds)
  },
}))

// Canonical patch path: resource events (any origin — UI in either window,
// watcher imports, path tracker, startup check) land here as hydrated full
// records. Only project buckets already in the cache are patched; a created
// resource for an uncached project is picked up when that project is first
// fetched. Untouched buckets keep referential identity (no spurious renders).
registerEntityHandler('resource', (change: DataChange) => {
  const store = useResourceStore.getState()

  if (change.bulk) {
    // Payload degraded to ids — refresh every cached bucket instead of patching
    for (const pid of Object.keys(store.resourcesByProject)) void store.fetchByProject(pid)
    return
  }

  if (change.op === 'deleted') {
    const ids = new Set(change.ids ?? [])
    if (ids.size === 0) return
    useResourceStore.setState((s) => {
      let anyChanged = false
      const updated: Record<string, Resource[]> = {}
      for (const [pid, resources] of Object.entries(s.resourcesByProject)) {
        const next = resources.filter((r) => !ids.has(r.id))
        updated[pid] = next.length === resources.length ? resources : next
        anyChanged = anyChanged || next.length !== resources.length
      }
      return anyChanged ? { resourcesByProject: updated } : s
    })
    return
  }

  const records = (change.records ?? []) as Resource[]
  if (records.length === 0) return
  useResourceStore.setState((s) => {
    let anyChanged = false
    const updated = { ...s.resourcesByProject }
    for (const rec of records) {
      // Remove from any bucket it no longer belongs to (project moves)
      for (const [pid, resources] of Object.entries(updated)) {
        if (pid === rec.projectId) continue
        if (resources.some((r) => r.id === rec.id)) {
          updated[pid] = resources.filter((r) => r.id !== rec.id)
          anyChanged = true
        }
      }
      const bucket = updated[rec.projectId]
      if (!bucket) continue // project not cached — fetched on first open
      const idx = bucket.findIndex((r) => r.id === rec.id)
      updated[rec.projectId] = idx === -1 ? [...bucket, rec] : bucket.map((r) => (r.id === rec.id ? rec : r))
      anyChanged = true
    }
    return anyChanged ? { resourcesByProject: updated } : s
  })
})

// Tag renames/deletes must be reflected in the tags[] arrays embedded in
// cached Resource records (the tag→resource cascade); buckets without a
// matching tag keep referential identity so unrelated views don't re-render.
registerEntityHandler('tag', (change: DataChange) => {
  const renames = new Map<string, string>()
  if (change.op === 'updated' && change.records) {
    for (const rec of change.records as Array<{ id: string; name?: string }>) {
      if (rec.name !== undefined) renames.set(rec.id, rec.name)
    }
  }
  const deleted = change.op === 'deleted' ? new Set(change.ids ?? []) : new Set<string>()
  if (renames.size === 0 && deleted.size === 0) return

  useResourceStore.setState((s) => {
    let anyChanged = false
    const updated: Record<string, Resource[]> = {}
    for (const [pid, resources] of Object.entries(s.resourcesByProject)) {
      let bucketChanged = false
      const next = resources.map((r) => {
        const touched = r.tags.some((t) => renames.has(t.id) || deleted.has(t.id))
        if (!touched) return r
        bucketChanged = true
        return {
          ...r,
          tags: r.tags
            .filter((t) => !deleted.has(t.id))
            .map((t) => (renames.has(t.id) ? { ...t, name: renames.get(t.id)! } : t)),
        }
      })
      updated[pid] = bucketChanged ? next : resources
      anyChanged = anyChanged || bucketChanged
    }
    return anyChanged ? { resourcesByProject: updated } : s
  })
})
