import { EventEmitter } from 'events'
import { writeFileSync, readFileSync, existsSync } from 'fs'
import type { Settings } from '../../src/types/settings'
import { DEFAULTS } from '../../src/types/settings'

const CURRENT_SCHEMA_VERSION = 2

// Saved window position/size — internal, not user-configurable via UI
export interface WindowBoundsState {
  x: number
  y: number
  width: number
  height: number
  maximized: boolean
}

// Record of the entities the first-run tutorial seeded, so "Delete all tutorial
// assets" can remove exactly the seeded set (by id) and leave user data untouched.
// Internal state — never exposed in the Settings UI and deliberately NOT a Settings
// key, so a factory reset cannot clear it and re-trigger seeding.
export interface TutorialManifest {
  version: number
  seededAt: number
  folderPath: string | null
  groupIds: string[]
  projectIds: string[]
  resourceIds: string[]
  tagNames: string[]
  watchFolderId: string | null
}

interface SettingsFile {
  // user-facing settings (all keys from Settings)
  skin?: string
  hotkey?: string
  homeKey?: string
  rememberWindowBounds?: boolean
  minimizeButtonAction?: string
  closeButtonAction?: string
  startMinimized?: boolean
  trayClickAction?: string
  overlayWidth?: number
  overlayHeight?: number
  overlayVerticalPosition?: number
  overlayResultLimit?: number
  overlayEscBehavior?: string
  overlayEnterAction?: string
  watcherNotificationsEnabled?: boolean
  watcherNotifyOnAdded?: boolean
  watcherNotifyOnMissing?: boolean
  watcherNotifyOnMove?: boolean
  watcherNotificationDuration?: number
  copyNotificationsEnabled?: boolean
  copyNotificationDuration?: number
  toastPosition?: string
  recentItemsCount?: number
  rememberGroupExpansion?: boolean
  preservePageState?: boolean
  launchOnLogin?: boolean
  explorerContextMenu?: boolean
  // legacy — read during v2 migration only; never written after schema v2
  theme?: string
  // internal
  _schemaVersion?: number
  _migrated?: boolean        // legacy flag; presence of true means schema version >= 1
  _windowBounds?: WindowBoundsState | null
  _trayHintShown?: boolean   // one-time "app keeps running in tray" balloon
  _tutorialSeeded?: boolean  // one-time first-run auto-seed gate
  _tutorialManifest?: TutorialManifest | null
}

const emitter = new EventEmitter()
let settingsPath = ''
let inMemory: Settings = { ...DEFAULTS }
let _schemaVersion = 0
let _windowBounds: WindowBoundsState | null = null
let _trayHintShown = false
let _tutorialSeeded = false
let _tutorialManifest: TutorialManifest | null = null

export function loadSettings(path: string): void {
  settingsPath = path
  if (!existsSync(path)) {
    inMemory = { ...DEFAULTS }
    _schemaVersion = CURRENT_SCHEMA_VERSION
    return
  }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as SettingsFile
    // Derive effective version: explicit field wins; legacy _migrated flag = 1
    _schemaVersion = raw._schemaVersion ?? (raw._migrated ? 1 : 0)

    let migrationRan = false

    // v2: remap discarded skins and resolve the defunct (light, default) combination
    if (_schemaVersion < 2) {
      const oldSkin = typeof raw.skin === 'string' ? raw.skin : 'default'
      const oldTheme = typeof raw.theme === 'string' ? raw.theme : 'system'
      if (['03', '04', '20'].includes(oldSkin)) {
        raw.skin = 'default'
      } else if (oldSkin === 'default' && oldTheme === 'light') {
        raw.skin = '08'
      }
      _schemaVersion = 2
      migrationRan = true
    }

    inMemory = mergeWithDefaults(raw)
    _windowBounds = raw._windowBounds ?? null
    _trayHintShown = raw._trayHintShown ?? false
    _tutorialSeeded = raw._tutorialSeeded ?? false
    _tutorialManifest = raw._tutorialManifest ?? null

    if (migrationRan) persist()
  } catch {
    inMemory = { ...DEFAULTS }
    _schemaVersion = CURRENT_SCHEMA_VERSION
  }
}

function mergeWithDefaults(raw: SettingsFile): Settings {
  const result = { ...DEFAULTS } as Settings
  for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const rawVal = (raw as Record<string, unknown>)[key]
    if (rawVal !== undefined && typeof rawVal === typeof DEFAULTS[key]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(result as any)[key] = rawVal
    }
  }
  return result
}

function persist(): void {
  if (!settingsPath) return
  const fileData: SettingsFile = {
    ...inMemory,
    _schemaVersion,
    _windowBounds,
    _trayHintShown,
    _tutorialSeeded,
    _tutorialManifest,
  }
  writeFileSync(settingsPath, JSON.stringify(fileData, null, 2), 'utf-8')
}

export function get<K extends keyof Settings>(key: K): Settings[K] {
  return inMemory[key]
}

export function getAll(): Settings {
  return { ...inMemory }
}

export function set<K extends keyof Settings>(key: K, value: Settings[K]): void {
  inMemory[key] = value
  persist()
  emitter.emit('change', getAll())
}

export function setAll(values: Settings): void {
  inMemory = { ...values }
  persist()
  emitter.emit('change', getAll())
}

export function onChange(listener: (settings: Settings) => void): () => void {
  emitter.on('change', listener)
  return () => emitter.off('change', listener)
}

export function needsV1Migration(): boolean {
  return _schemaVersion < 1
}

export function applyMigration(patch: Partial<Settings>): void {
  for (const key of Object.keys(patch) as (keyof Settings)[]) {
    if (key in DEFAULTS) {
      const val = patch[key]
      if (val !== undefined && typeof val === typeof DEFAULTS[key]) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ;(inMemory as any)[key] = val
      }
    }
  }
  _schemaVersion = Math.max(_schemaVersion, 1)
  persist()
}

export function getWindowBounds(): WindowBoundsState | null {
  return _windowBounds
}

export function saveWindowBounds(bounds: WindowBoundsState | null): void {
  _windowBounds = bounds
  persist()
}

export function wasTrayHintShown(): boolean {
  return _trayHintShown
}

export function markTrayHintShown(): void {
  _trayHintShown = true
  persist()
}

// ── Tutorial first-run gate + seed manifest ──────────────────────────────────

export function wasTutorialSeeded(): boolean {
  return _tutorialSeeded
}

export function markTutorialSeeded(): void {
  _tutorialSeeded = true
  persist()
}

export function getTutorialManifest(): TutorialManifest | null {
  return _tutorialManifest
}

export function saveTutorialManifest(manifest: TutorialManifest | null): void {
  _tutorialManifest = manifest
  persist()
}
