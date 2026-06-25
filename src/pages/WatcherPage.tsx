import React, { useEffect, useState } from 'react'
import type { WatchFolder, Tag, ProjectWatchFolder } from '../types'
import { Group, Panel, Separator } from 'react-resizable-panels'
import type { Layout } from 'react-resizable-panels'
import { api } from '../utils/ipc'
import { useProjectStore } from '../store/projectStore'
import { useWatcherStore, ensureWatcherLoaded } from '../store/watcherStore'
import { useUIStore } from '../store/uiStore'
import { WatcherFolderList } from '../components/watcher/WatcherFolderList'
import { WatcherDetailPane } from '../components/watcher/WatcherDetailPane'
import { WatcherCreateStepper } from '../components/watcher/WatcherCreateStepper'
import { WatcherActivityTab } from '../components/watcher/WatcherActivityTab'
import { ConfirmDialog } from '../components/common/ConfirmDialog'
import { PageBanner } from '../components/common/PageBanner'
import { ActivityIcon, ListIcon } from '../components/common/Icon'
import { folderDisplayLabel } from '../utils/watcherSummary'
import { usePreservedState, readPreservedState, writePreservedState } from '../hooks/usePreservedPageState'

// ── Panel layout persistence ───────────────────────────────────────────────

const PANEL_LAYOUT_KEY = 'devhub:watcher-2pane-layout'

function loadPanelLayout(): Layout | undefined {
  try {
    const raw = localStorage.getItem(PANEL_LAYOUT_KEY)
    return raw ? (JSON.parse(raw) as Layout) : undefined
  } catch { return undefined }
}

// ── Page modes ─────────────────────────────────────────────────────────────

type PageMode = 'browse' | 'create' | 'activity'

interface ConfirmDeleteState {
  id: string
  label: string
}

// Pulse glyph for the Activity tab — echoes the Watcher waveform without being
// the identical ActivityIcon mark already sitting in the page banner. Inherits
// currentColor + the icon set's stroke style (presentational only).
function ActivityPulseIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <polyline points="2 12 6 12 8 7 11 17 13 10 15 13 18 13 20 16 22 12" />
    </svg>
  )
}

// ── Main component ─────────────────────────────────────────────────────────

export function WatcherPage() {
  const projects = useProjectStore((s) => s.projects)
  const pendingWatcherFolderId = useUIStore((s) => s.pendingWatcherFolderId)
  const setPendingWatcherFolderId = useUIStore((s) => s.setPendingWatcherFolderId)

  // Folders/assignments come from the shared live watcher store (patched by
  // data events from any origin — incl. folder root-moves detected by the
  // watcher itself); the page keeps only UI state in the session cache
  const folders = useWatcherStore((s) => s.folders)
  const allAssignments = useWatcherStore((s) => s.assignments)
  const loading = useWatcherStore((s) => !s.loaded)
  const [allTagNames, setAllTagNames] = useState<string[]>([])
  const [selectedId, setSelectedId] = usePreservedState<string | null>('watcher:selectedId', null)
  const [mode, setMode] = useState<PageMode>(() => readPreservedState<PageMode>('watcher:mode') ?? 'browse')
  const [confirmDelete, setConfirmDelete] = useState<ConfirmDeleteState | null>(null)

  // Preserve the active tab, mapping 'create' to 'browse' so a restore can
  // never land in the wizard without its (deliberately unpreserved) draft
  useEffect(() => {
    writePreservedState('watcher:mode', mode === 'create' ? 'browse' : mode)
  }, [mode])

  // ── Data loading ─────────────────────────────────────────────────────────

  useEffect(() => {
    ensureWatcherLoaded()
    api.getAllTags().then((tags: Tag[]) => setAllTagNames(tags.map((t) => t.name)))
  }, [])

  useEffect(() => {
    if (!pendingWatcherFolderId) return
    setPendingWatcherFolderId(null)
    setSelectedId(pendingWatcherFolderId)
    setMode('browse')
  }, [pendingWatcherFolderId])

  // ── Derived state ─────────────────────────────────────────────────────────

  const selectedFolder = folders.find((f) => f.id === selectedId) ?? null
  const selectedAssignments = allAssignments.filter((a) => a.folderId === selectedId)

  // ── Handlers ──────────────────────────────────────────────────────────────

  function handleFolderSelect(id: string) {
    setSelectedId(id)
    setMode('browse')
  }

  function handleAddClick() {
    setSelectedId(null)
    setMode('create')
  }

  function handleCreated(folder: WatchFolder) {
    // Optimistic upsert so the selection resolves immediately; the created
    // event confirms within the flush window
    useWatcherStore.getState().upsertFolder(folder)
    setSelectedId(folder.id)
    setMode('browse')
  }

  function handleFolderUpdate(updated: WatchFolder) {
    useWatcherStore.getState().upsertFolder(updated)
  }

  function handleAssignmentsChange(updated: ProjectWatchFolder[]) {
    if (selectedId) useWatcherStore.getState().upsertAssignments(selectedId, updated)
  }

  function handleDeleteRequest(id: string) {
    const folder = folders.find((f) => f.id === id)
    if (!folder) return
    setConfirmDelete({ id, label: folderDisplayLabel(folder) })
  }

  async function handleDeleteConfirm() {
    if (!confirmDelete) return
    await api.deleteWatchFolder(confirmDelete.id)
    if (selectedId === confirmDelete.id) {
      setSelectedId(null)
      setMode('browse')
    }
    setConfirmDelete(null)
  }

  async function handleToggleEnable(folder: WatchFolder) {
    const updated = await api.updateWatchFolder(folder.id, { enabled: !folder.enabled })
    handleFolderUpdate(updated)
  }

  async function handleToggleEnabledInPane(val: boolean) {
    if (!selectedFolder) return
    const updated = await api.updateWatchFolder(selectedFolder.id, { enabled: val })
    handleFolderUpdate(updated)
  }

  // ── Summary counts ────────────────────────────────────────────────────────

  const enabledCount = folders.filter((f) => f.enabled).length

  // ── Mode tab bar ──────────────────────────────────────────────────────────

  function selectMode(id: PageMode) {
    setMode(id)
    if (id === 'browse' && !selectedId && folders.length > 0) setSelectedId(folders[0].id)
  }

  // Left/right arrows cycle between the two tabs (cheap roving focus)
  function handleTabKey(e: React.KeyboardEvent, id: PageMode) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    selectMode(id === 'browse' ? 'activity' : 'browse')
    const strip = e.currentTarget.parentElement
    const next = strip?.querySelector<HTMLButtonElement>(`[data-tab="${id === 'browse' ? 'activity' : 'browse'}"]`)
    next?.focus()
  }

  function ModeTab({ id, label, icon }: { id: PageMode; label: string; icon: React.ReactNode }) {
    const isActive = mode === id
    return (
      <button
        role="tab"
        aria-selected={isActive}
        data-tab={id}
        tabIndex={isActive ? 0 : -1}
        onClick={() => selectMode(id)}
        onKeyDown={(e) => handleTabKey(e, id)}
        className="tabstrip-tab inline-flex items-center gap-2 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-0"
        style={{
          padding: '10px 14px 9px', fontSize: 15, fontWeight: 500,
          background: 'none', border: 'none', cursor: 'pointer',
          borderBottom: `3px solid ${isActive ? 'var(--clr-accent-info)' : 'transparent'}`,
          marginBottom: -1, whiteSpace: 'nowrap',
          borderRadius: 0, outlineColor: 'var(--clr-accent-info)',
        }}
      >
        {icon}
        {label}
      </button>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Banner */}
      <PageBanner
        icon={<ActivityIcon size={14} />}
        title="Watcher"
        summary={`${folders.length} watcher${folders.length !== 1 ? 's' : ''}${enabledCount > 0 ? ` · ${enabledCount} active` : ''}`}
      />

      {/* Mode tab bar */}
      <div role="tablist" aria-label="Watcher views" style={{ display: 'flex', gap: 6, borderBottom: '1px solid var(--clr-border)', padding: '0 16px', flexShrink: 0, borderRadius: 0 }}>
        <ModeTab id="browse" label="Browse / Edit" icon={<ListIcon size={17} />} />
        <ModeTab id="activity" label="Activity" icon={<ActivityPulseIcon size={17} />} />
      </div>

      {/* ── ACTIVITY mode ── */}
      {mode === 'activity' && (
        <div style={{ flex: 1, overflow: 'hidden', minHeight: 0 }}>
          <WatcherActivityTab folders={folders} projects={projects} />
        </div>
      )}

      {/* ── CREATE mode ── */}
      {mode === 'create' && (
        <div style={{ flex: 1, overflow: 'hidden', minHeight: 0 }}>
          <WatcherCreateStepper
            projects={projects}
            existingPaths={folders.map((f) => f.path)}
            allTagNames={allTagNames}
            onCancel={() => setMode('browse')}
            onCreated={handleCreated}
          />
        </div>
      )}

      {/* ── BROWSE mode — 2-panel layout: list + pipeline detail ── */}
      {mode === 'browse' && (
        <div style={{ flex: 1, overflow: 'hidden', minHeight: 0 }}>
          <Group
            orientation="horizontal"
            defaultLayout={loadPanelLayout() ?? { p1: 28, p2: 72 }}
            onLayoutChanged={(layout) => {
              try { localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(layout)) } catch {}
            }}
            className="flex-1 overflow-hidden"
          >
            {/* Pane 1 — Watcher list */}
            <Panel id="p1" minSize="160px">
              <WatcherFolderList
                folders={folders}
                projects={projects}
                allAssignments={allAssignments}
                selectedId={selectedId}
                loading={loading}
                onSelect={handleFolderSelect}
                onAdd={handleAddClick}
                onDeleteRequest={handleDeleteRequest}
                onToggleEnable={handleToggleEnable}
              />
            </Panel>

            <Separator className="w-1 flex-none bg-gray-700/40 hover:bg-blue-500/30 transition-colors cursor-col-resize" />

            {/* Pane 2 — Pipeline detail */}
            <Panel id="p2" minSize="320px">
              {selectedFolder ? (
                <WatcherDetailPane
                  folder={selectedFolder}
                  folders={folders}
                  assignments={selectedAssignments}
                  projects={projects}
                  allTagNames={allTagNames}
                  onUpdate={handleFolderUpdate}
                  onAssignmentsChange={handleAssignmentsChange}
                  onToggleEnabled={handleToggleEnabledInPane}
                  onDeleteRequest={() => handleDeleteRequest(selectedFolder.id)}
                />
              ) : (
                <NoSelectionPane onAdd={handleAddClick} hasFolders={folders.length > 0} />
              )}
            </Panel>
          </Group>
        </div>
      )}

      {/* Delete confirm */}
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete "${confirmDelete.label}"?`}
          message="All project assignments will be removed. Event history will be kept."
          confirmLabel="Delete"
          onConfirm={handleDeleteConfirm}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )
}

// ── Empty state pane ───────────────────────────────────────────────────────

function NoSelectionPane({ onAdd, hasFolders }: { onAdd: () => void; hasFolders: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 8, padding: 24 }}>
      <ActivityIcon size={28} />
      <p style={{ fontSize: 13, color: 'var(--clr-text-secondary)', textAlign: 'center', margin: 0 }}>
        {hasFolders
          ? 'Select a watcher from the list'
          : 'A watcher monitors a folder and adds new files to your projects automatically.'}
      </p>
      <p style={{ fontSize: 11, color: 'var(--clr-text-dim)', textAlign: 'center', margin: 0 }}>
        {hasFolders ? 'or ' : ''}
        <button onClick={onAdd} style={{ color: 'var(--clr-accent-info)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 11 }}>
          {hasFolders ? 'add a new watcher' : 'Create your first watcher'}
        </button>
      </p>
    </div>
  )
}
