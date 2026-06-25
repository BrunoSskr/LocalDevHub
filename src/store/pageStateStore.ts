import { create } from 'zustand'

// Session-scoped cache backing the "Remember page state when navigating"
// setting. Holds UI state (search, selection, scroll, collapse) for the
// Resource Types, All Tags, and Watcher pages so it survives unmount.
// In-memory only — never persisted, so every app launch starts fresh.
interface PageStateStore {
  values: Record<string, unknown>
  setValue: (key: string, value: unknown) => void
  removeKeys: (keys: string[]) => void
  clearAll: () => void
}

export const usePageStateStore = create<PageStateStore>((set) => ({
  values: {},
  setValue: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
  // Data-event invalidation drops cached fetch results for unmounted pages so
  // a later remount fetches fresh instead of replaying a pre-mutation frame
  removeKeys: (keys) =>
    set((s) => {
      const values = { ...s.values }
      for (const k of keys) delete values[k]
      return { values }
    }),
  clearAll: () => set({ values: {} }),
}))
