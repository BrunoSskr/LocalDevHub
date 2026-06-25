import React from 'react'
import ReactDOM from 'react-dom/client'
import '../assets/index.css'
import '../assets/skins.css'
import { App } from './App'
import { initDataEvents } from '../utils/dataEvents'
import { applySkin } from '../utils/skin'
import { useUIStore } from '../store/uiStore'
import { useProjectStore } from '../store/projectStore'
import { useResourceStore } from '../store/resourceStore'
import { useTypeStore } from '../store/typeStore'
import { useTagCatalogStore } from '../store/tagCatalogStore'
import { useLabelTagStore } from '../store/labelTagStore'
import { useGroupStore } from '../store/groupStore'
import { useWatcherStore } from '../store/watcherStore'
import { usePageStateStore } from '../store/pageStateStore'

// All store modules are already evaluated via the App import above, so their
// data-event registrations are in place before the warm-up fires
initDataEvents()

// Store handles for diagnostics and the audit/demo-*.mjs acceptance scripts
// (subscribe counters, render-cause bisection). Harmless in production: the
// renderer loads only local first-party code.
;(window as unknown as Record<string, unknown>).__devhubStores = {
  uiStore: useUIStore,
  projectStore: useProjectStore,
  resourceStore: useResourceStore,
  typeStore: useTypeStore,
  tagCatalogStore: useTagCatalogStore,
  labelTagStore: useLabelTagStore,
  groupStore: useGroupStore,
  watcherStore: useWatcherStore,
  pageStateStore: usePageStateStore,
}

// ── Skin: apply synchronously before first paint ──────────────────────────────
// getAllSettings() is a synchronous preload call — no async gap, no flash.
const _boot = window.electronAPI.getAllSettings()
applySkin(_boot.skin)

// Unless the user opted into remembering expansion, groups start collapsed on
// every launch: clear the persisted expand/collapse state so loadCollapsed()
// returns {} and the default kicks in (collapsed). Mid-session toggles are
// still saved for in-session navigation; they're just wiped on the next launch.
if (!_boot.rememberGroupExpansion) {
  localStorage.removeItem('sidebar_group_collapsed')
}

window.electronAPI.onSettingsChanged((s) => {
  applySkin(s.skin)
})

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
