import { create } from 'zustand'
import { api } from '../utils/ipc'
import {
  registerEntityHandler,
  registerRehydrate,
  registerInvalidation,
  fetchWithRaceGuard,
} from '../utils/dataEvents'
import type { DataChange } from '../types/dataEvents'
import type { GroupRecord } from '../types'

// Shared live group list — replaces the per-view fetch-on-mount islands
// (Sidebar dbGroups, Home/GroupView/GroupHome/SearchPage groups, the
// types:groups preserved cache). Patched from group events; group-tag edits
// refresh the embedded tags arrays.

interface GroupStore {
  groups: GroupRecord[]
  /** False until the first fetch lands — don't prune selections against it. */
  loaded: boolean
  fetchGroups: () => Promise<void>
}

export const useGroupStore = create<GroupStore>((set) => ({
  groups: [],
  loaded: false,
  fetchGroups: () =>
    fetchWithRaceGuard(
      ['group', 'groupTag'],
      () => api.getGroups(),
      (groups) => set({ groups, loaded: true }),
    ),
}))

function refetchGroups(): void {
  void useGroupStore.getState().fetchGroups()
}

registerEntityHandler('group', (change: DataChange) => {
  if (change.bulk || (change.op !== 'deleted' && !change.records)) {
    // ids-only (reorder, setGroupTags signal) — refresh
    refetchGroups()
    return
  }
  useGroupStore.setState((s) => {
    if (change.op === 'deleted') {
      const ids = new Set(change.ids ?? [])
      return { groups: s.groups.filter((g) => !ids.has(g.id)) }
    }
    const records = change.records as Array<Partial<GroupRecord> & { id: string }>
    let groups = s.groups
    for (const rec of records) {
      groups = groups.some((g) => g.id === rec.id)
        ? groups.map((g) => (g.id === rec.id ? { ...g, ...rec } : g))
        : [...groups, { name: '', createdAt: Date.now(), tags: [], ...rec } as GroupRecord]
    }
    return { groups }
  })
})
// GroupRecord embeds tags[] — refresh when group tags change anywhere
registerInvalidation(['groupTag'], refetchGroups)
registerRehydrate(refetchGroups)
