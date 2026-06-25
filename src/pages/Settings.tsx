import React, { useState, useRef, useEffect } from 'react'
import { GlobalIgnoreList } from '../components/settings/GlobalIgnoreList'
import { SkinPreview } from '../components/settings/SkinPreview'
import { ConfirmDialog } from '../components/common/ConfirmDialog'
import { api } from '../utils/ipc'
import { useSettingsStore } from '../store/settingsStore'
import type { Settings } from '../types/settings'
import { DEFAULTS } from '../types/settings'
import { SKIN_META } from '../utils/skin'

// ── Navigation ────────────────────────────────────────────────────────────────

type Section =
  | 'general'
  | 'appearance'
  | 'keyboard'
  | 'window'
  | 'overlay'
  | 'notifications'
  | 'files'
  | 'data'
  | 'about'

const NAV: { id: Section; label: string }[] = [
  { id: 'general',       label: 'General' },
  { id: 'appearance',    label: 'Appearance' },
  { id: 'keyboard',      label: 'Keyboard Shortcuts' },
  { id: 'window',        label: 'Window & Tray' },
  { id: 'overlay',       label: 'Overlay' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'files',         label: 'Files & Watching' },
  { id: 'data',          label: 'Data & Storage' },
  { id: 'about',         label: 'About' },
]

// ── Shared control primitives ─────────────────────────────────────────────────

function SectionHeader({ title, description, onReset }: { title: string; description: string; onReset?: () => void }) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-sm font-semibold text-gray-100">{title}</h2>
        <p className="text-xs text-gray-500 mt-0.5">{description}</p>
      </div>
      {onReset && (
        <button onClick={onReset} className="text-xs px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-100 flex-shrink-0">
          Reset to defaults
        </button>
      )}
    </div>
  )
}

function SettingRow({ children, disabled }: { children: React.ReactNode; disabled?: boolean }) {
  return (
    <div className={disabled ? 'opacity-40 pointer-events-none' : ''}>
      {children}
    </div>
  )
}

function SettingToggle({ label, description, checked, onChange, disabled }: {
  label: string
  description?: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <SettingRow disabled={disabled}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium text-gray-200">{label}</p>
          {description && <p className="text-xs text-gray-500 mt-0.5">{description}</p>}
        </div>
        <button
          role="switch"
          aria-checked={checked}
          onClick={() => onChange(!checked)}
          className={`relative flex-shrink-0 w-9 h-5 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
            checked ? 'bg-blue-500' : 'bg-gray-600'
          }`}
        >
          <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`} />
        </button>
      </div>
    </SettingRow>
  )
}

function SettingNumber({ label, description, value, min, max, onChange }: {
  label: string
  description?: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}) {
  const [local, setLocal] = useState(String(value))

  useEffect(() => { setLocal(String(value)) }, [value])

  function commit() {
    const n = Number(local)
    if (!isNaN(n) && n >= min && n <= max) onChange(n)
    else setLocal(String(value))
  }

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-gray-200">{label}</p>
        {description && <p className="text-xs text-gray-500 mt-0.5">{description}</p>}
      </div>
      <input
        type="number"
        value={local}
        min={min}
        max={max}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit() }}
        className="w-20 text-xs text-right bg-gray-800 border border-gray-600 text-gray-100 px-2 py-1 focus:outline-none focus:border-blue-400"
      />
    </div>
  )
}

function SettingSlider({ label, description, value, min, max, step, unit, onChange, disabled }: {
  label: string
  description?: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange: (v: number) => void
  disabled?: boolean
}) {
  return (
    <SettingRow disabled={disabled}>
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-gray-200">{label}</p>
            {description && <p className="text-xs text-gray-500 mt-0.5">{description}</p>}
          </div>
          <span className="text-xs text-gray-400 font-mono flex-shrink-0">{value}{unit}</span>
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full accent-blue-500"
        />
      </div>
    </SettingRow>
  )
}

function SettingSelect<T extends string | number>({ label, description, value, options, onChange }: {
  label: string
  description?: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-gray-200">{label}</p>
        {description && <p className="text-xs text-gray-500 mt-0.5">{description}</p>}
      </div>
      <select
        value={String(value)}
        onChange={(e) => onChange(e.target.value as unknown as T)}
        className="text-xs bg-gray-800 border border-gray-600 text-gray-100 px-2 py-1 focus:outline-none focus:border-blue-400"
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
        ))}
      </select>
    </div>
  )
}

function Divider() {
  return <div className="border-t border-gray-700/60 my-1" />
}

// ── Keyboard helpers ──────────────────────────────────────────────────────────

function KeyBadge({ label }: { label: string }) {
  return (
    <span className="px-1.5 py-0.5 bg-gray-700 border border-gray-500 rounded-sm text-xs font-mono text-gray-100">
      {label}
    </span>
  )
}

function HotkeyBadges({ hotkey }: { hotkey: string }) {
  const keys = hotkey
    .split('+')
    .map((k) => k.replace('CommandOrControl', 'Ctrl').replace('Super', 'Win'))
  return (
    <span className="flex items-center gap-1">
      {keys.map((k, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="text-gray-500 text-xs mx-0.5">+</span>}
          <KeyBadge label={k} />
        </React.Fragment>
      ))}
    </span>
  )
}

// ── Section panes ─────────────────────────────────────────────────────────────

interface PaneProps {
  settings: Settings
  setSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => void | Promise<void>
}

function AppearancePane({ settings, setSetting }: PaneProps) {
  const [focusedSkinId, setFocusedSkinId] = useState(settings.skin)
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})

  useEffect(() => {
    setFocusedSkinId(settings.skin)
  }, [settings.skin])

  function moveFocus(direction: 1 | -1) {
    const ids = SKIN_META.map((s) => s.id)
    const next = ids[(ids.indexOf(focusedSkinId) + direction + ids.length) % ids.length]
    setFocusedSkinId(next)
    cardRefs.current[next]?.focus()
  }

  return (
    <>
      <SectionHeader
        title="Appearance"
        description="Choose your visual skin."
        onReset={() => setSetting('skin', DEFAULTS.skin)}
      />

      <div className="mt-5">
        <p className="text-xs text-gray-500 mb-3">Visual skin</p>
        <div
          role="radiogroup"
          aria-label="Visual skin"
          className="grid gap-3"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); moveFocus(1) }
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); moveFocus(-1) }
            else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSetting('skin', focusedSkinId) }
          }}
        >
          {SKIN_META.map((skin) => {
            const isSelected = settings.skin === skin.id
            const isFocused = focusedSkinId === skin.id

            return (
              <div
                key={skin.id}
                ref={(el) => { cardRefs.current[skin.id] = el }}
                role="radio"
                aria-checked={isSelected}
                aria-label={skin.name}
                tabIndex={isFocused ? 0 : -1}
                onClick={() => { setSetting('skin', skin.id); setFocusedSkinId(skin.id) }}
                className="relative flex flex-col cursor-pointer overflow-hidden outline-none"
                style={{
                  borderRadius: 'var(--card-radius)',
                  boxShadow: isSelected
                    ? '0 0 0 2px var(--clr-accent-info)'
                    : '0 0 0 1px var(--clr-border)',
                  ...(isFocused && !isSelected
                    ? { outline: '2px solid var(--clr-accent-info)', outlineOffset: '2px' }
                    : {}),
                  userSelect: 'none',
                  transition: 'box-shadow 150ms',
                } as React.CSSProperties}
              >
                <SkinPreview skin={skin} />

                {isSelected && (
                  <div
                    className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center z-10"
                    style={{ backgroundColor: 'var(--clr-accent-info)', pointerEvents: 'none' }}
                  >
                    <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                      <path d="M1 4L3.8 7L9 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                )}

                <div className="px-2.5 py-2" style={{ backgroundColor: 'var(--clr-bg-elevated)', flex: 1 }}>
                  <p className="text-xs font-medium leading-tight" style={{ color: 'var(--clr-text-primary)' }}>
                    {skin.name}
                  </p>
                  <p className="text-xs leading-tight mt-0.5" style={{ color: 'var(--clr-text-dim)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } as React.CSSProperties}>
                    {skin.description}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

// AltGr on Croatian and many European layouts is reported as Ctrl+Alt, so a
// Ctrl+Alt+<character> global shortcut (without Shift) swallows the AltGr
// character (e.g. @ { } [ ]) in every application system-wide.
function altGrCollision(hotkey: string): boolean {
  const parts = hotkey.split('+')
  const key = parts[parts.length - 1]
  return (
    parts.includes('CommandOrControl') &&
    parts.includes('Alt') &&
    !parts.includes('Shift') &&
    key.length === 1
  )
}

function KeyboardPane({ settings, setSetting }: PaneProps) {
  const [recording, setRecording] = useState(false)
  const [pendingHotkey, setPendingHotkey] = useState<string | null>(null)
  const [hotkeyError, setHotkeyError] = useState('')
  const [recordingHomeKey, setRecordingHomeKey] = useState(false)
  const [pendingHomeKey, setPendingHomeKey] = useState<string | null>(null)

  useEffect(() => {
    if (!recording) return
    function handleKeyDown(e: KeyboardEvent) {
      e.preventDefault(); e.stopPropagation()
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return
      if (!e.ctrlKey && !e.altKey && !e.metaKey) { setHotkeyError('Must include Ctrl, Alt, or Win'); return }
      const parts: string[] = []
      if (e.ctrlKey)  parts.push('CommandOrControl')
      if (e.altKey)   parts.push('Alt')
      if (e.shiftKey) parts.push('Shift')
      if (e.metaKey)  parts.push('Super')
      let key = e.key
      if (key === ' ') key = 'Space'
      else if (key.length === 1) key = key.toUpperCase()
      parts.push(key)
      setPendingHotkey(parts.join('+'))
      setHotkeyError('')
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [recording])

  useEffect(() => {
    if (!recordingHomeKey) return
    function handleKeyDown(e: KeyboardEvent) {
      e.preventDefault(); e.stopPropagation()
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return
      setPendingHomeKey(e.key === ' ' ? 'Space' : e.key)
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [recordingHomeKey])

  async function handleSaveHotkey() {
    if (!pendingHotkey) return
    try {
      await setSetting('hotkey', pendingHotkey)
      setRecording(false); setPendingHotkey(null); setHotkeyError('')
    } catch { setHotkeyError('Failed to register shortcut') }
  }

  function handleSaveHomeKey() {
    if (!pendingHomeKey) return
    setSetting('homeKey', pendingHomeKey)
    setRecordingHomeKey(false); setPendingHomeKey(null)
  }

  return (
    <>
      <SectionHeader
        title="Keyboard Shortcuts"
        description="Customize hotkeys for overlay and navigation."
        onReset={() => { setSetting('hotkey', DEFAULTS.hotkey); setSetting('homeKey', DEFAULTS.homeKey) }}
      />

      <div className="flex flex-col gap-5">
        {/* Global hotkey */}
        <div className="flex flex-col gap-2">
          <div>
            <p className="text-xs font-medium text-gray-200">Global overlay hotkey</p>
            <p className="text-xs text-gray-500 mt-0.5">Opens the quick-search overlay from anywhere on the system.</p>
          </div>
          {!recording ? (
            <div className="flex items-center gap-3">
              <HotkeyBadges hotkey={settings.hotkey} />
              <button onClick={() => { setRecording(true); setPendingHotkey(null); setHotkeyError('') }}
                className="text-xs text-blue-400 hover:text-blue-300">Change</button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 px-3 py-2 bg-gray-800 border border-blue-400 min-h-[36px]">
                {pendingHotkey
                  ? <><span className="text-xs text-gray-500">Detected:</span><HotkeyBadges hotkey={pendingHotkey} /></>
                  : <span className="text-xs text-gray-500">Press your shortcut…</span>}
              </div>
              {hotkeyError && <p className="text-xs text-red-400">{hotkeyError}</p>}
              {pendingHotkey && altGrCollision(pendingHotkey) && (
                <p className="text-xs text-yellow-400">
                  Warning: on Croatian and many European layouts AltGr equals Ctrl+Alt, so this
                  shortcut would block typing AltGr characters (such as @ {'{'} {'}'} [ ]) in all
                  applications. Consider adding Shift or picking a different key.
                </p>
              )}
              <div className="flex gap-2">
                <button onClick={handleSaveHotkey} disabled={!pendingHotkey}
                  className="text-xs px-2 py-1 btn-primary disabled:cursor-not-allowed">Save</button>
                <button onClick={() => { setRecording(false); setPendingHotkey(null); setHotkeyError('') }}
                  className="text-xs px-2 py-1 text-gray-400 hover:text-gray-100">Cancel</button>
              </div>
            </div>
          )}
        </div>

        <Divider />

        {/* Home key */}
        <div className="flex flex-col gap-2">
          <div>
            <p className="text-xs font-medium text-gray-200">Home key</p>
            <p className="text-xs text-gray-500 mt-0.5">Navigates to the home screen when no input is focused.</p>
          </div>
          {!recordingHomeKey ? (
            <div className="flex items-center gap-3">
              <KeyBadge label={settings.homeKey} />
              <button onClick={() => { setRecordingHomeKey(true); setPendingHomeKey(null) }}
                className="text-xs text-blue-400 hover:text-blue-300">Change</button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 px-3 py-2 bg-gray-800 border border-blue-400 min-h-[36px]">
                {pendingHomeKey
                  ? <><span className="text-xs text-gray-500">Detected:</span><KeyBadge label={pendingHomeKey} /></>
                  : <span className="text-xs text-gray-500">Press any key…</span>}
              </div>
              <div className="flex gap-2">
                <button onClick={handleSaveHomeKey} disabled={!pendingHomeKey}
                  className="text-xs px-2 py-1 btn-primary disabled:cursor-not-allowed">Save</button>
                <button onClick={() => { setRecordingHomeKey(false); setPendingHomeKey(null) }}
                  className="text-xs px-2 py-1 text-gray-400 hover:text-gray-100">Cancel</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}

function WindowPane({ settings, setSetting }: PaneProps) {
  return (
    <>
      <SectionHeader
        title="Window & Tray"
        description="Control window sizing, startup, and tray behavior."
        onReset={() => {
          setSetting('rememberWindowBounds', DEFAULTS.rememberWindowBounds)
          setSetting('minimizeButtonAction', DEFAULTS.minimizeButtonAction)
          setSetting('closeButtonAction', DEFAULTS.closeButtonAction)
          setSetting('startMinimized', DEFAULTS.startMinimized)
          setSetting('trayClickAction', DEFAULTS.trayClickAction)
        }}
      />
      <div className="flex flex-col gap-5">
        <SettingToggle
          label="Remember window size and position"
          description="Restore the window to its last size and position on next launch."
          checked={settings.rememberWindowBounds}
          onChange={(v) => setSetting('rememberWindowBounds', v)}
        />
        <SettingToggle
          label="Start minimized to tray"
          description="DevHub starts hidden in the system tray instead of opening the window."
          checked={settings.startMinimized}
          onChange={(v) => setSetting('startMinimized', v)}
        />
        <Divider />
        <SettingSelect
          label="Minimize button"
          description="What the minimize button in the title bar does."
          value={settings.minimizeButtonAction}
          options={[
            { value: 'tray' as const,    label: 'Hide to tray' },
            { value: 'taskbar' as const, label: 'Minimize to taskbar' },
          ]}
          onChange={(v) => setSetting('minimizeButtonAction', v)}
        />
        <SettingSelect
          label="Close button (X)"
          description="What the close button in the title bar does."
          value={settings.closeButtonAction}
          options={[
            { value: 'tray' as const, label: 'Hide to tray' },
            { value: 'quit' as const, label: 'Quit DevHub' },
          ]}
          onChange={(v) => setSetting('closeButtonAction', v)}
        />
        <Divider />
        <SettingSelect
          label="Tray icon click"
          description="What a single click on the tray icon opens. Double-click always opens the window."
          value={settings.trayClickAction}
          options={[
            { value: 'show' as const,    label: 'Open DevHub' },
            { value: 'overlay' as const, label: 'Open quick search' },
          ]}
          onChange={(v) => setSetting('trayClickAction', v)}
        />
      </div>
    </>
  )
}

function OverlayPane({ settings, setSetting }: PaneProps) {
  return (
    <>
      <SectionHeader
        title="Overlay"
        description="Customize the quick-search overlay dimensions and placement."
        onReset={() => {
          setSetting('overlayWidth', DEFAULTS.overlayWidth)
          setSetting('overlayHeight', DEFAULTS.overlayHeight)
          setSetting('overlayVerticalPosition', DEFAULTS.overlayVerticalPosition)
          setSetting('overlayResultLimit', DEFAULTS.overlayResultLimit)
          setSetting('overlayEscBehavior', DEFAULTS.overlayEscBehavior)
          setSetting('overlayEnterAction', DEFAULTS.overlayEnterAction)
        }}
      />
      <div className="flex flex-col gap-5">
        <SettingNumber
          label="Width"
          description="Overlay window width in pixels."
          value={settings.overlayWidth}
          min={400}
          max={900}
          onChange={(v) => setSetting('overlayWidth', v)}
        />
        <SettingNumber
          label="Height"
          description="Overlay window height in pixels."
          value={settings.overlayHeight}
          min={300}
          max={700}
          onChange={(v) => setSetting('overlayHeight', v)}
        />
        <SettingSlider
          label="Vertical position"
          description="How far from the top of the screen the overlay appears."
          value={settings.overlayVerticalPosition}
          min={5}
          max={60}
          step={1}
          unit="%"
          onChange={(v) => setSetting('overlayVerticalPosition', v)}
        />
        <Divider />
        <SettingSelect
          label="Recent results limit"
          description="Maximum recent items shown when the overlay opens with no query."
          value={settings.overlayResultLimit}
          options={[
            { value: 3 as const,  label: '3' },
            { value: 5 as const,  label: '5' },
            { value: 8 as const,  label: '8' },
            { value: 10 as const, label: '10' },
          ]}
          onChange={(v) => setSetting('overlayResultLimit', Number(v) as 3 | 5 | 8 | 10)}
        />
        <SettingSelect
          label="Escape key"
          description="What pressing Esc does while a search query is entered."
          value={settings.overlayEscBehavior}
          options={[
            { value: 'close' as const, label: 'Close immediately' },
            { value: 'clear' as const, label: 'Clear search first, then close' },
          ]}
          onChange={(v) => setSetting('overlayEscBehavior', v)}
        />
        <SettingSelect
          label="Enter key action"
          description="What Enter does on the selected result — Shift+Enter performs the other action. When a result has no file location, Enter always opens it in DevHub."
          value={settings.overlayEnterAction}
          options={[
            { value: 'open' as const,   label: 'Open in DevHub' },
            { value: 'reveal' as const, label: 'Reveal in folder' },
          ]}
          onChange={(v) => setSetting('overlayEnterAction', v)}
        />
      </div>
    </>
  )
}

function NotificationsPane({ settings, setSetting }: PaneProps) {
  const subWatcher = !settings.watcherNotificationsEnabled
  const subCopy = !settings.copyNotificationsEnabled
  return (
    <>
      <SectionHeader
        title="Notifications"
        description="Control which events show toast notifications."
        onReset={() => {
          setSetting('watcherNotificationsEnabled', DEFAULTS.watcherNotificationsEnabled)
          setSetting('watcherNotifyOnAdded', DEFAULTS.watcherNotifyOnAdded)
          setSetting('watcherNotifyOnMissing', DEFAULTS.watcherNotifyOnMissing)
          setSetting('watcherNotifyOnMove', DEFAULTS.watcherNotifyOnMove)
          setSetting('watcherNotificationDuration', DEFAULTS.watcherNotificationDuration)
          setSetting('copyNotificationsEnabled', DEFAULTS.copyNotificationsEnabled)
          setSetting('copyNotificationDuration', DEFAULTS.copyNotificationDuration)
          setSetting('toastPosition', DEFAULTS.toastPosition)
        }}
      />
      <div className="flex flex-col gap-5">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Watcher</p>
        <SettingToggle
          label="Show watcher notifications"
          description="Display a toast when the file watcher detects changes."
          checked={settings.watcherNotificationsEnabled}
          onChange={(v) => setSetting('watcherNotificationsEnabled', v)}
        />
        <SettingToggle
          label="New files added"
          description="Notify when the watcher creates a resource for a new file."
          checked={settings.watcherNotifyOnAdded}
          onChange={(v) => setSetting('watcherNotifyOnAdded', v)}
          disabled={subWatcher}
        />
        <SettingToggle
          label="Missing files"
          description="Notify when a tracked file can no longer be found."
          checked={settings.watcherNotifyOnMissing}
          onChange={(v) => setSetting('watcherNotifyOnMissing', v)}
          disabled={subWatcher}
        />
        <SettingToggle
          label="Moved / renamed files"
          description="Notify when a tracked file is moved or renamed."
          checked={settings.watcherNotifyOnMove}
          onChange={(v) => setSetting('watcherNotifyOnMove', v)}
          disabled={subWatcher}
        />
        <SettingSlider
          label="Watcher notification duration"
          description="How long each watcher notification stays on screen."
          value={settings.watcherNotificationDuration}
          min={2}
          max={20}
          step={1}
          unit="s"
          onChange={(v) => setSetting('watcherNotificationDuration', v)}
          disabled={subWatcher}
        />
        <Divider />
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Copy &amp; Clipboard</p>
        <SettingToggle
          label="Show copy notifications"
          description="Display a toast when text or paths are copied to the clipboard."
          checked={settings.copyNotificationsEnabled}
          onChange={(v) => setSetting('copyNotificationsEnabled', v)}
        />
        <SettingSlider
          label="Copy notification duration"
          description="How long each copy notification stays on screen."
          value={settings.copyNotificationDuration}
          min={1}
          max={10}
          step={1}
          unit="s"
          onChange={(v) => setSetting('copyNotificationDuration', v)}
          disabled={subCopy}
        />
        <Divider />
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Display</p>
        <SettingSelect
          label="Toast position"
          description="Screen corner where toast notifications appear."
          value={settings.toastPosition}
          options={[
            { value: 'bottom-right' as const, label: 'Bottom right' },
            { value: 'bottom-left' as const,  label: 'Bottom left' },
            { value: 'top-right' as const,    label: 'Top right' },
            { value: 'top-left' as const,     label: 'Top left' },
          ]}
          onChange={(v) => setSetting('toastPosition', v)}
        />
      </div>
    </>
  )
}

function FilesPane() {
  return (
    <>
      <SectionHeader title="Files & Watching" description="Global patterns ignored by all watch folders." />
      <GlobalIgnoreList />
    </>
  )
}

interface TutorialStatus { present: boolean; folderPath: string | null }

function GeneralPane({ settings, setSetting }: PaneProps) {
  const [confirmReset, setConfirmReset] = useState(false)
  const [pendingContextMenuEnable, setPendingContextMenuEnable] = useState(false)

  const [tutorialStatus, setTutorialStatus] = useState<TutorialStatus | null>(null)
  const [confirmTutorialDelete, setConfirmTutorialDelete] = useState(false)
  const [deleteTutorialFolder, setDeleteTutorialFolder] = useState(false)
  const [tutorialBusy, setTutorialBusy] = useState(false)

  useEffect(() => { api.getTutorialStatus().then(setTutorialStatus) }, [])

  function handleContextMenuToggle(v: boolean) {
    if (v) setPendingContextMenuEnable(true)
    else setSetting('explorerContextMenu', false)
  }

  async function handleResetAll() {
    await window.electronAPI.resetAllSettings()
    setConfirmReset(false)
  }

  async function handleTutorialDelete() {
    setTutorialBusy(true)
    const status = await api.deleteTutorialAssets({ deleteFolder: deleteTutorialFolder })
    setTutorialStatus(status)
    setTutorialBusy(false)
    setConfirmTutorialDelete(false)
    setDeleteTutorialFolder(false)
  }

  async function handleTutorialRestore() {
    setTutorialBusy(true)
    const status = await api.restoreTutorial()
    setTutorialStatus(status)
    setTutorialBusy(false)
  }

  return (
    <>
      <SectionHeader title="General" description="Global app preferences and factory reset." />
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-gray-200">Reset all settings</p>
          <p className="text-xs text-gray-500">Restore every setting to its factory default. This cannot be undone.</p>
          <button
            onClick={() => setConfirmReset(true)}
            className="self-start text-xs px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-100 mt-1"
          >
            Reset to defaults
          </button>
        </div>
        <Divider />
        <SettingToggle
          label="Launch on login"
          description="Start DevHub automatically when Windows starts."
          checked={settings.launchOnLogin}
          onChange={(v) => setSetting('launchOnLogin', v)}
        />
        <Divider />
        <SettingToggle
          label="Explorer context menu"
          description="Add 'Edit in DevHub' to the Windows Explorer right-click menu for files and folders."
          checked={settings.explorerContextMenu}
          onChange={handleContextMenuToggle}
        />
        <Divider />
        <SettingSelect
          label="Recently accessed items"
          description="How many items the 'Recently Accessed' sections on Home and group pages show."
          value={settings.recentItemsCount}
          options={[
            { value: 3 as const,  label: '3' },
            { value: 6 as const,  label: '6' },
            { value: 9 as const,  label: '9' },
            { value: 12 as const, label: '12' },
          ]}
          onChange={(v) => setSetting('recentItemsCount', Number(v) as 3 | 6 | 9 | 12)}
        />
        <SettingToggle
          label="Remember sidebar group expansion"
          description="Restore which sidebar groups were expanded on next launch. When off, groups start collapsed."
          checked={settings.rememberGroupExpansion}
          onChange={(v) => setSetting('rememberGroupExpansion', v)}
        />
        <SettingToggle
          label="Remember page state when navigating"
          description="Keep search, selection, and scroll position on Resource Types, All Tags, and Watcher when you return to them. Cleared when the app closes."
          checked={settings.preservePageState}
          onChange={(v) => setSetting('preservePageState', v)}
        />
        <Divider />
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-gray-200">Onboarding tutorial</p>
          {tutorialStatus?.present ? (
            <>
              <p className="text-xs text-gray-500">
                Remove the seeded tutorial groups, projects, cards, and tags. Tags you have reused on
                your own resources are kept. Your own data is never touched.
              </p>
              <button
                onClick={() => setConfirmTutorialDelete(true)}
                disabled={tutorialBusy}
                className="self-start text-xs px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-100 mt-1 disabled:opacity-50"
              >
                Delete all tutorial assets
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-gray-500">
                The onboarding tutorial is not currently installed. Restore it to walk through DevHub’s
                features again — this never affects anything you have already created.
              </p>
              <button
                onClick={handleTutorialRestore}
                disabled={tutorialBusy || tutorialStatus === null}
                className="self-start text-xs px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-100 mt-1 disabled:opacity-50"
              >
                {tutorialBusy ? 'Restoring…' : 'Restore tutorial'}
              </button>
            </>
          )}
        </div>
      </div>

      {confirmTutorialDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          onClick={(e) => { if (e.target === e.currentTarget) setConfirmTutorialDelete(false) }}
        >
          <div role="dialog" aria-modal="true" className="bg-gray-800 border border-gray-700 w-96 flex flex-col overflow-hidden" style={{ borderRadius: 'var(--border-radius-lg)' }}>
            <div className="px-4 py-3 border-b border-gray-700">
              <h3 className="text-sm font-semibold text-gray-100">Delete all tutorial assets</h3>
            </div>
            <div className="px-4 py-3 flex flex-col gap-3">
              <p className="text-sm text-gray-300">
                This removes the seeded tutorial groups, projects, cards, and unused tutorial tags. This
                cannot be undone (you can restore a fresh copy later).
              </p>
              <label className="flex items-start gap-2 text-xs text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteTutorialFolder}
                  onChange={(e) => setDeleteTutorialFolder(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Also delete the demo folder on disk
                  {tutorialStatus?.folderPath && (
                    <span className="block font-mono text-gray-500 break-all mt-0.5">{tutorialStatus.folderPath}</span>
                  )}
                </span>
              </label>
            </div>
            <div className="px-4 py-3 border-t border-gray-700 flex justify-end gap-2">
              <button onClick={() => { setConfirmTutorialDelete(false); setDeleteTutorialFolder(false) }} className="px-3 py-1.5 text-sm btn-ghost">
                Cancel
              </button>
              <button onClick={handleTutorialDelete} disabled={tutorialBusy} className="px-3 py-1.5 text-sm btn-danger disabled:opacity-50">
                {tutorialBusy ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmReset && (
        <ConfirmDialog
          title="Reset all settings"
          message="This will restore every setting to its factory default. This cannot be undone."
          confirmLabel="Reset"
          onConfirm={handleResetAll}
          onCancel={() => setConfirmReset(false)}
        />
      )}

      {pendingContextMenuEnable && (
        <ConfirmDialog
          title="Add Explorer context menu"
          message="This writes an entry to the Windows registry (HKCU) so Explorer shows 'Edit in DevHub' when you right-click files and folders. You can remove it at any time by toggling this setting off."
          confirmLabel="Add entry"
          onConfirm={() => { setSetting('explorerContextMenu', true); setPendingContextMenuEnable(false) }}
          onCancel={() => setPendingContextMenuEnable(false)}
        />
      )}
    </>
  )
}

function DataPane() {
  const [exportStatus, setExportStatus] = useState<'idle' | 'success' | 'error'>('idle')
  const [importError, setImportError] = useState('')
  const [pendingImportData, setPendingImportData] = useState<string | null>(null)
  const [dataPath, setDataPath] = useState('')
  const [pathCopied, setPathCopied] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { api.getDataPath().then(setDataPath) }, [])

  async function handleExport() {
    try {
      const result = await api.exportData()
      if (result?.success) { setExportStatus('success'); setTimeout(() => setExportStatus('idle'), 3000) }
    } catch { setExportStatus('error'); setTimeout(() => setExportStatus('idle'), 3000) }
  }

  function handleImportFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const text = ev.target?.result as string
      try {
        const data = JSON.parse(text)
        if (!data.version || !Array.isArray(data.projects) || !Array.isArray(data.resources)) {
          setImportError('Invalid backup file format'); return
        }
        setPendingImportData(text); setImportError('')
      } catch { setImportError('Could not parse JSON file') }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  async function handleConfirmImport() {
    if (!pendingImportData) return
    // Main reloads ALL windows after a successful import (incl. the overlay)
    try {
      const result = await api.importData(pendingImportData)
      if (result?.success) setPendingImportData(null)
      else { setImportError(result?.error ?? 'Import failed'); setPendingImportData(null) }
    } catch { setImportError('Import failed'); setPendingImportData(null) }
  }

  async function handleCopyPath() {
    if (!dataPath) return
    await api.copyToClipboard(dataPath)
    setPathCopied(true)
    setTimeout(() => setPathCopied(false), 2000)
  }

  return (
    <>
      <SectionHeader title="Data & Storage" description="Export, restore, and locate your app data." />

      <div className="flex flex-col gap-7">
        {/* Data location */}
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-gray-200">Data location</p>
          <p className="text-xs text-gray-500">All projects, resources, and settings are stored here.</p>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs font-mono text-gray-400 truncate flex-1 min-w-0 bg-gray-800 px-2 py-1 border border-gray-700">
              {dataPath || '—'}
            </span>
            <button onClick={handleCopyPath}
              className="text-xs px-2 py-1 bg-gray-700 hover:bg-gray-600 text-gray-100 flex-shrink-0">
              {pathCopied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <Divider />

        {/* Export */}
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-gray-200">Export</p>
          <p className="text-xs text-gray-500">Save all projects, resources, and settings to a backup file.</p>
          <div className="flex items-center gap-3 mt-1">
            <button onClick={handleExport}
              className="text-xs px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-100">
              Export all data
            </button>
            {exportStatus === 'success' && <span className="text-xs text-green-400">Exported successfully.</span>}
            {exportStatus === 'error'   && <span className="text-xs text-red-400">Export failed.</span>}
          </div>
        </div>

        {/* Import */}
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-gray-200">Import</p>
          <p className="text-xs text-gray-500">Restore from a backup. This replaces all existing data.</p>
          <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImportFileChange} />
          <button onClick={() => fileInputRef.current?.click()} className="text-xs px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-100 self-start mt-1">
            Import from backup
          </button>
          {importError && <p className="text-xs text-red-400">{importError}</p>}
        </div>
      </div>

      {pendingImportData && (
        <ConfirmDialog
          title="Import backup"
          message="This will replace all existing data. This cannot be undone."
          confirmLabel="Import"
          onConfirm={handleConfirmImport}
          onCancel={() => setPendingImportData(null)}
        />
      )}
    </>
  )
}

function AboutPane() {
  const [version, setVersion] = useState('')

  useEffect(() => { api.getAppVersion().then(setVersion) }, [])

  return (
    <>
      <SectionHeader title="About" description="Version information and useful links." />
      <div className="flex flex-col gap-5">
        <div>
          <p className="text-xs text-gray-500 mb-1">Version</p>
          <p className="text-sm font-mono text-gray-100">{version || '—'}</p>
        </div>
        <Divider />
        <div className="flex flex-col gap-2">
          <p className="text-xs text-gray-500">Links</p>
          <p className="text-xs text-gray-600 italic">Repository and issue tracker links will appear here.</p>
        </div>
      </div>
    </>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function Settings() {
  const { settings, setSetting } = useSettingsStore()
  const [activeSection, setActiveSection] = useState<Section>('general')

  function renderContent() {
    switch (activeSection) {
      case 'general':       return <GeneralPane       settings={settings} setSetting={setSetting} />
      case 'appearance':    return <AppearancePane    settings={settings} setSetting={setSetting} />
      case 'keyboard':      return <KeyboardPane      settings={settings} setSetting={setSetting} />
      case 'window':        return <WindowPane        settings={settings} setSetting={setSetting} />
      case 'overlay':       return <OverlayPane       settings={settings} setSetting={setSetting} />
      case 'notifications': return <NotificationsPane settings={settings} setSetting={setSetting} />
      case 'files':         return <FilesPane />
      case 'data':          return <DataPane />
      case 'about':         return <AboutPane />
    }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3 border-b border-gray-700 flex-shrink-0 flex items-center" style={{ minHeight: '54px' }}>
        <h1 className="text-base font-bold text-gray-100 leading-tight tracking-tight">Settings</h1>
      </div>

      {/* Body */}
      <div className="flex flex-1 min-h-0">
        {/* Left nav rail */}
        <nav className="w-44 flex-shrink-0 border-r border-gray-700 overflow-y-auto py-2">
          {NAV.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setActiveSection(id)}
              className={`w-full text-left px-4 py-2 text-xs transition-colors ${
                activeSection === id
                  ? 'text-gray-100 bg-[var(--clr-selected-bg)] border-l-2 border-transparent'
                  : 'text-gray-400 border-l-2 border-transparent hover:text-gray-200 hover:bg-[var(--clr-hover-bg-subtle)]'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Section content */}
        <div className="flex-1 overflow-y-auto [scrollbar-gutter:stable] px-6 py-5">
          {renderContent()}
        </div>
      </div>
    </div>
  )
}
