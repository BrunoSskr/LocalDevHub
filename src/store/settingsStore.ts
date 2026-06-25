import { create } from 'zustand'
import type { Settings } from '../types/settings'
import { usePageStateStore } from './pageStateStore'

interface SettingsStore {
  settings: Settings
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>
}

// Seed synchronously from the boot snapshot injected by the preload.
// This value is already post-migration (migration ran synchronously in the preload).
const bootSettings: Settings = window.electronAPI.getAllSettings()

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: bootSettings,

  setSetting: async (key, value) => {
    // Optimistic update so controls feel instant
    const previous = get().settings[key]
    set((s) => ({ settings: { ...s.settings, [key]: value } }))
    // Turning page-state preservation off discards cached page state
    // immediately, so the very next navigation loads fresh
    if (key === 'preservePageState' && value === false) {
      usePageStateStore.getState().clearAll()
    }
    try {
      await window.electronAPI.updateSetting(key as string, value)
      // The main-process broadcast confirms the final state via onSettingsChanged
    } catch (err) {
      // Main rejected the update (e.g. hotkey registration failed) — roll back
      set((s) => ({ settings: { ...s.settings, [key]: previous } }))
      throw err
    }
  },
}))

// Live updates pushed from main process (covers all windows, including overlay)
window.electronAPI.onSettingsChanged((settings) => {
  useSettingsStore.setState({ settings })
  // Covers disables coming from outside this window's setSetting call
  // (other windows, factory reset) — clearing an empty cache is a no-op
  if (!settings.preservePageState) {
    usePageStateStore.getState().clearAll()
  }
})
