import React from 'react'
import ReactDOM from 'react-dom/client'
import '../assets/index.css'
import '../assets/skins.css'
import { OverlaySearch } from '../components/overlay/OverlaySearch'
import { initDataEvents } from '../utils/dataEvents'
import { applySkin } from '../utils/skin'

initDataEvents()

// ── Skin: apply synchronously before first paint ──────────────────────────────
const _boot = window.electronAPI.getAllSettings()
applySkin(_boot.skin)

window.electronAPI.onSettingsChanged((s) => {
  applySkin(s.skin)
})

ReactDOM.createRoot(document.getElementById('overlay-root') as HTMLElement).render(
  <React.StrictMode>
    <OverlaySearch />
  </React.StrictMode>
)
