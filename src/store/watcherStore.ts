import { create } from 'zustand'
import { api } from '../utils/ipc'
import { registerEntityHandler, registerRehydrate, fetchWithRaceGuard } from '../utils/dataEvents'
import type { DataChange } from '../types/dataEvents'
import type { WatchFolder, ProjectWatchFolder } from '../types'

// Shared live watch-folder + assignment state — replaces WatcherPage's
// preserved islands and its per-file loadFolders() reload. Patched from
// watchFolder/watchAssignment events, which also delivers folder root-move
// liveness (updateWatchFolder emits when the watcher detects a move).

interface WatcherStore {
  folders: WatchFolder[]
  assignments: ProjectWatchFolder[]
  /** False until the first fetch lands. */
  loaded: boolean
  fetchAll: () => Promise<void>
  /** Optimistic upserts for the mutating window (events confirm ≤75ms later). */
  upsertFolder: (folder: WatchFolder) => void
  upsertAssignments: (folderId: string, assignments: ProjectWatchFolder[]) => void
}

export const useWatcherStore = create<WatcherStore>((set) => ({
  folders: [],
  assignments: [],
  loaded: false,

  fetchAll: () =>
    fetchWithRaceGuard(
      ['watchFolder', 'watchAssignment'],
      async () => {
        const folders = await api.getWatchFolders()
        const groups = await Promise.all(folders.map((f) => api.getWatchFolderAssignments(f.id)))
        return { folders, assignments: groups.flat() }
      },
      (result) => set({ ...result, loaded: true }),
    ),

  upsertFolder: (folder) =>
    set((s) => ({
      folders: s.folders.some((f) => f.id === folder.id)
        ? s.folders.map((f) => (f.id === folder.id ? folder : f))
        : [...s.folders, folder],
    })),

  upsertAssignments: (folderId, assignments) =>
    set((s) => ({
      assignments: [...s.assignments.filter((a) => a.folderId !== folderId), ...assignments],
    })),
}))

function refetch(): void {
  void useWatcherStore.getState().fetchAll()
}

registerEntityHandler('watchFolder', (change: DataChange) => {
  if (change.bulk || (change.op !== 'deleted' && !change.records)) {
    refetch()
    return
  }
  useWatcherStore.setState((s) => {
    if (change.op === 'deleted') {
      const ids = new Set(change.ids ?? [])
      return {
        folders: s.folders.filter((f) => !ids.has(f.id)),
        // mirror the FK cascade on project_watch_folders
        assignments: s.assignments.filter((a) => !ids.has(a.folderId)),
      }
    }
    const records = change.records as WatchFolder[]
    let folders = s.folders
    for (const rec of records) {
      folders = folders.some((f) => f.id === rec.id)
        ? folders.map((f) => (f.id === rec.id ? { ...f, ...rec } : f))
        : [...folders, rec]
    }
    return { folders }
  })
})

registerEntityHandler('watchAssignment', (change: DataChange) => {
  if (change.bulk || (change.op !== 'deleted' && !change.records)) {
    refetch()
    return
  }
  useWatcherStore.setState((s) => {
    if (change.op === 'deleted') {
      const ids = new Set(change.ids ?? [])
      return { assignments: s.assignments.filter((a) => !ids.has(a.id)) }
    }
    const records = change.records as ProjectWatchFolder[]
    let assignments = s.assignments
    for (const rec of records) {
      assignments = assignments.some((a) => a.id === rec.id)
        ? assignments.map((a) => (a.id === rec.id ? { ...a, ...rec } : a))
        : [...assignments, rec]
    }
    return { assignments }
  })
})

registerRehydrate(refetch)

/** Warm-up helper for isolated mounts (tests, future entry points). */
export function ensureWatcherLoaded(): void {
  if (!useWatcherStore.getState().loaded) refetch()
}
