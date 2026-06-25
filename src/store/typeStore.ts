import { create } from 'zustand'
import { api } from '../utils/ipc'
import { registerEntityHandler, registerRehydrate, fetchWithRaceGuard } from '../utils/dataEvents'
import type { DataChange } from '../types/dataEvents'
import type { ResourceTypeDefinition, CreateTypeInput, UpdateTypeInput } from '../types'

interface TypeStore {
  types: ResourceTypeDefinition[]
  fetchTypes: () => Promise<void>
  createType: (data: CreateTypeInput) => Promise<ResourceTypeDefinition>
  updateType: (id: string, data: UpdateTypeInput) => Promise<ResourceTypeDefinition>
  deleteType: (id: string) => Promise<void>
  reorderTypes: (orderedIds: string[]) => Promise<void>
}

export const useTypeStore = create<TypeStore>((set) => ({
  types: [],

  fetchTypes: async () => {
    const types = await api.getResourceTypes()
    set({ types })
  },

  createType: async (data) => {
    const created = await api.createResourceType(data)
    set((s) => ({ types: [...s.types, created].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)) }))
    return created
  },

  updateType: async (id, data) => {
    const updated = await api.updateResourceType(id, data)
    set((s) => ({ types: s.types.map((t) => (t.id === id ? updated : t)) }))
    return updated
  },

  deleteType: async (id) => {
    await api.deleteResourceType(id)
    set((s) => ({ types: s.types.filter((t) => t.id !== id) }))
  },

  reorderTypes: async (orderedIds) => {
    await api.reorderTypes(orderedIds)
    set((s) => ({
      types: s.types
        .map((t) => {
          const pos = orderedIds.indexOf(t.id)
          return pos === -1 ? t : { ...t, sortOrder: pos + 1 }
        })
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    }))
  },
}))

function sortTypes(types: ResourceTypeDefinition[]): ResourceTypeDefinition[] {
  return [...types].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
}

function refetchTypes(): void {
  void fetchWithRaceGuard(
    ['resourceType'],
    () => api.getResourceTypes(),
    (types) => useTypeStore.setState({ types }),
  )
}

// Live updates from any origin/window: record payloads patch in place;
// ids-only updates (reorder, per-project auto-tags signal) refetch.
registerEntityHandler('resourceType', (change: DataChange) => {
  if (change.bulk || (change.op !== 'deleted' && !change.records)) {
    refetchTypes()
    return
  }
  useTypeStore.setState((s) => {
    if (change.op === 'deleted') {
      const ids = new Set(change.ids ?? [])
      return { types: s.types.filter((t) => !ids.has(t.id)) }
    }
    const records = change.records as ResourceTypeDefinition[]
    let types = s.types
    for (const rec of records) {
      types = types.some((t) => t.id === rec.id)
        ? types.map((t) => (t.id === rec.id ? { ...t, ...rec } : t))
        : [...types, rec]
    }
    return { types: sortTypes(types) }
  })
})
registerRehydrate(refetchTypes)
