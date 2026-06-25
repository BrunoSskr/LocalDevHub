import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { WatchFolder, ProjectWatchFolder, Project, WatcherEvent, WatcherDryRunResult } from '../../types'
import { api } from '../../utils/ipc'
import { useInvalidation } from '../../utils/dataEvents'
import { useTypeStore } from '../../store/typeStore'
import { ChipList } from '../common/ChipList'
import { TagInput } from '../common/TagInput'
import { TypeDropdown } from '../common/TypeDropdown'
import { ToggleSwitch } from '../common/ToggleSwitch'
import { WatcherDryRunBar } from './WatcherDryRunBar'
import { WatcherAssignmentRow } from './WatcherAssignmentRow'
import { buildWatcherSummary, watcherStatus, folderDisplayLabel } from '../../utils/watcherSummary'
import { usePreservedState, usePreservedScroll, useEffectOnDepChange } from '../../hooks/usePreservedPageState'

// ── Shared inline styles (same ramp as the create stepper) ─────────────────

const FL: React.CSSProperties = {
  fontSize: 10, fontWeight: 600, color: 'var(--clr-text-micro)',
  textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 4,
}
const FH: React.CSSProperties = {
  fontSize: 10, color: 'var(--clr-text-micro)', marginTop: 3,
}
const INP: React.CSSProperties = {
  width: '100%', background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)',
  color: 'var(--clr-text-primary)', fontSize: 11, padding: '5px 9px', borderRadius: 4, outline: 'none',
}
const BTN_MUTED: React.CSSProperties = {
  fontSize: 11, color: 'var(--clr-text-micro)', background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0,
}
const BTN_LINK: React.CSSProperties = {
  fontSize: 11, color: 'var(--clr-accent-info)', background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0,
}
const EXT_LBL: React.CSSProperties = {
  fontSize: 10, fontFamily: 'monospace',
  background: 'var(--clr-bg-inset)', color: 'var(--clr-text-secondary)',
  border: '1px solid var(--clr-border)', padding: '2px 7px', borderRadius: 3,
  display: 'inline-block', whiteSpace: 'nowrap',
}

// ── Pipeline card shell ─────────────────────────────────────────────────────

type CardId = 'when' | 'classify' | 'projects'

interface CardProps {
  id: CardId
  label: string
  icon: string
  summary: string
  warning?: string | null
  annotation?: React.ReactNode
  expanded: boolean
  onToggle: () => void
  headerRef: (el: HTMLButtonElement | null) => void
  onHeaderKeyDown: (e: React.KeyboardEvent) => void
  children: React.ReactNode
}

function PipelineCard({
  id, label, icon, summary, warning, annotation,
  expanded, onToggle, headerRef, onHeaderKeyDown, children,
}: CardProps) {
  // No overflow:hidden on the card — TypeDropdown menus inside the body are
  // absolutely positioned and must be able to escape the card bounds
  return (
    <div style={{
      background: 'var(--clr-bg-surface)',
      border: `1px solid ${expanded ? 'color-mix(in srgb, var(--clr-accent-info) 40%, var(--clr-border))' : 'var(--clr-border)'}`,
      borderRadius: 'var(--card-radius)',
    }}>
      <button
        ref={headerRef}
        onClick={onToggle}
        onKeyDown={onHeaderKeyDown}
        aria-expanded={expanded}
        aria-controls={`watcher-card-${id}`}
        style={{
          display: 'flex', alignItems: 'flex-start', gap: 10, width: '100%',
          padding: '9px 12px', background: expanded ? 'color-mix(in srgb, var(--clr-bg-elevated) 20%, transparent)' : 'transparent',
          border: 'none', borderLeft: `2px solid ${expanded ? 'var(--clr-accent-info)' : 'var(--clr-border)'}`,
          borderRadius: expanded ? 'var(--card-radius) var(--card-radius) 0 0' : 'var(--card-radius)',
          cursor: 'pointer', textAlign: 'left',
        }}
      >
        <span style={{
          fontSize: 13, color: expanded ? 'var(--clr-accent-info)' : 'var(--clr-text-dim)',
          flexShrink: 0, marginTop: 1,
        }}>
          {icon}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{
              fontSize: 9, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase',
              color: expanded ? 'var(--clr-accent-info)' : 'var(--clr-text-dim)',
            }}>
              {label}
            </span>
            {warning && (
              <span style={{
                fontSize: 10, color: 'var(--clr-accent-warn)', fontWeight: 500,
                padding: '0 5px', borderRadius: 99,
                border: '1px solid color-mix(in srgb, var(--clr-accent-warn) 30%, transparent)',
                background: 'color-mix(in srgb, var(--clr-accent-warn) 8%, transparent)',
              }}>
                ⚠ {warning}
              </span>
            )}
            {annotation}
          </div>
          <div style={{
            fontSize: 11, color: 'var(--clr-text-secondary)', marginTop: 2,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {summary}
          </div>
        </div>
        <span style={{
          fontSize: 10, color: expanded ? 'var(--clr-accent-info)' : 'var(--clr-border-faint)',
          flexShrink: 0, marginTop: 3, transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform .15s',
        }}>
          ›
        </span>
      </button>

      {expanded && (
        <div
          id={`watcher-card-${id}`}
          role="region"
          aria-label={label}
          className="watcher-card-body"
          style={{ padding: '12px 14px', borderTop: '1px solid var(--clr-border)' }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

function Connector() {
  return <div style={{ width: 1, height: 14, background: 'var(--clr-border)', marginLeft: 22, flexShrink: 0 }} />
}

// ── WHEN editor (source + filter) ───────────────────────────────────────────

function WhenEditor({ folder, folders, onUpdate }: {
  folder: WatchFolder
  folders: WatchFolder[]
  onUpdate: (updated: WatchFolder) => void
}) {
  const [editingPath, setEditingPath] = useState(false)
  const [pathDraft, setPathDraft] = useState(folder.path)
  const [pathError, setPathError] = useState<string | null>(null)
  const [label, setLabel] = useState(folder.label ?? '')
  const [extensions, setExtensions] = useState(folder.extensions)
  const [blacklist, setBlacklist] = useState(folder.blacklist)
  const [depth, setDepth] = useState(folder.depth)

  useEffect(() => {
    setEditingPath(false)
    setPathDraft(folder.path)
    setPathError(null)
    setLabel(folder.label ?? '')
    setExtensions(folder.extensions)
    setBlacklist(folder.blacklist)
    setDepth(folder.depth)
  }, [folder.id])

  async function save(patch: Parameters<typeof api.updateWatchFolder>[1]) {
    const updated = await api.updateWatchFolder(folder.id, patch)
    onUpdate(updated)
  }

  async function handlePathSave() {
    const trimmed = pathDraft.trim()
    if (!trimmed || trimmed === folder.path) { setEditingPath(false); setPathDraft(folder.path); return }
    const dup = folders.find((f) => f.id !== folder.id && f.path === trimmed)
    if (dup) { setPathError('Another watcher is already watching this path.'); return }
    setPathError(null)
    await save({ path: trimmed })
    setEditingPath(false)
  }

  async function handleBrowse() {
    const picked = await api.openFolderPicker()
    if (!picked) return
    setPathDraft(picked)
    setEditingPath(true)
  }

  async function handleLabelBlur() {
    const trimmed = label.trim()
    if (trimmed !== (folder.label ?? '')) await save({ label: trimmed })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={FL}>Path</div>
        {editingPath ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                value={pathDraft}
                onChange={(e) => setPathDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handlePathSave()
                  if (e.key === 'Escape') { setEditingPath(false); setPathDraft(folder.path); setPathError(null) }
                }}
                autoFocus
                style={{ ...INP, flex: 1, fontFamily: 'monospace' }}
              />
              <button onClick={handleBrowse} style={BTN_MUTED}>Browse</button>
              <button onClick={handlePathSave} style={BTN_LINK}>Save</button>
              <button onClick={() => { setEditingPath(false); setPathDraft(folder.path); setPathError(null) }} style={{ ...BTN_MUTED, color: 'var(--clr-border-faint)' }}>✕</button>
            </div>
            {pathError && <span style={{ fontSize: 10, color: 'var(--clr-accent-danger)' }}>{pathError}</span>}
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ flex: 1, fontSize: 11, color: 'var(--clr-text-micro)', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={folder.path}>
              {folder.path}
            </span>
            <button onClick={handleBrowse} style={BTN_MUTED}>Browse</button>
            <button onClick={() => setEditingPath(true)} style={BTN_MUTED}>Edit</button>
          </div>
        )}
      </div>

      <div>
        <div style={FL}>Display label</div>
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={handleLabelBlur}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          placeholder="Friendly name (optional)"
          style={INP}
        />
        <div style={FH}>Shown in the watcher list. Defaults to the folder name.</div>
      </div>

      <div>
        <div style={FL}>Watch for file extensions</div>
        <ChipList
          values={extensions}
          onChange={(v) => { setExtensions(v); save({ extensions: v }) }}
          placeholder=".pdf  .docx  · Enter to add"
        />
        <div style={FH}>Leave empty to pick up all file types.</div>
      </div>

      <div>
        <div style={FL}>Ignore patterns</div>
        <ChipList
          values={blacklist}
          onChange={(v) => { setBlacklist(v); save({ blacklist: v }) }}
          placeholder="*.tmp  ~$*  · Enter to add"
        />
        <div style={FH}>Files and folders matching these patterns are skipped. Supports * ** and ?</div>
      </div>

      <div>
        <div style={FL}>Scan depth</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <input
            type="number"
            min={1}
            max={20}
            value={depth}
            onChange={(e) => {
              const n = Math.min(20, Math.max(1, parseInt(e.target.value, 10) || 1))
              setDepth(n)
              if (n !== folder.depth) save({ depth: n })
            }}
            style={{ ...INP, width: 64, textAlign: 'center' }}
          />
          <span style={{ fontSize: 10, color: 'var(--clr-text-micro)' }}>levels · 1 = top folder only, 20 = full recursion</span>
        </div>
      </div>
    </div>
  )
}

// ── CLASSIFY editor (watcher-level extension → type rules) ─────────────────

function ClassifyEditor({ folder, onUpdate }: {
  folder: WatchFolder
  onUpdate: (updated: WatchFolder) => void
}) {
  const { types } = useTypeStore()
  const [extensionTypes, setExtensionTypes] = useState(folder.extensionTypes)
  const [defaultType, setDefaultType] = useState(folder.defaultType ?? '')
  const [newExt, setNewExt] = useState('')
  const [newExtType, setNewExtType] = useState('')

  useEffect(() => {
    setExtensionTypes(folder.extensionTypes)
    setDefaultType(folder.defaultType ?? '')
    setNewExt('')
    setNewExtType('')
  }, [folder.id])

  async function applyExtensionTypes(updated: Record<string, string>) {
    setExtensionTypes(updated)
    const result = await api.updateWatchFolder(folder.id, { extensionTypes: updated })
    onUpdate(result)
  }

  async function handleDefaultTypeChange(typeId: string) {
    setDefaultType(typeId)
    const result = await api.updateWatchFolder(folder.id, { defaultType: typeId || null })
    onUpdate(result)
  }

  async function handleAddRule() {
    if (!newExt.trim() || !newExtType) return
    const ext = newExt.trim().startsWith('.') ? newExt.trim().toLowerCase() : '.' + newExt.trim().toLowerCase()
    if (extensionTypes[ext]) return
    await applyExtensionTypes({ ...extensionTypes, [ext]: newExtType })
    setNewExt('')
    setNewExtType('')
  }

  async function handleRemoveRule(ext: string) {
    const updated = { ...extensionTypes }
    delete updated[ext]
    await applyExtensionTypes(updated)
  }

  const rules = Object.entries(extensionTypes)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={FL}>Extension → Type rules</div>
        <div style={{ ...FH, marginTop: 0, marginBottom: 6 }}>
          Default classification for every project. Projects can override these in the next step.
        </div>
        {rules.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {rules.map(([ext, typeId]) => (
                <tr key={ext} style={{ borderBottom: '1px solid color-mix(in srgb, var(--clr-bg-elevated) 40%, transparent)' }}>
                  <td style={{ padding: '4px 0', verticalAlign: 'middle' }}>
                    <span style={EXT_LBL}>{ext}</span>
                  </td>
                  <td style={{ padding: '4px 8px', width: 20, textAlign: 'center', color: 'var(--clr-border-faint)', fontSize: 11, verticalAlign: 'middle' }}>→</td>
                  <td style={{ padding: '4px 0', verticalAlign: 'middle' }}>
                    <TypeDropdown
                      value={typeId}
                      types={types}
                      onChange={(id) => applyExtensionTypes({ ...extensionTypes, [ext]: id })}
                    />
                  </td>
                  <td style={{ width: 22, textAlign: 'right', verticalAlign: 'middle' }}>
                    <button
                      onClick={() => handleRemoveRule(ext)}
                      style={{ fontSize: 10, color: 'var(--clr-border)', background: 'none', border: 'none', cursor: 'pointer' }}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* Add-rule row */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6,
          marginTop: rules.length > 0 ? 6 : 0,
          paddingTop: rules.length > 0 ? 6 : 0,
          borderTop: rules.length > 0 ? '1px solid color-mix(in srgb, var(--clr-bg-elevated) 30%, transparent)' : undefined,
        }}>
          <input
            value={newExt}
            onChange={(e) => setNewExt(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleAddRule() }}
            placeholder=".ext"
            style={{
              width: 60, background: 'var(--clr-bg-base)', border: '1px solid var(--clr-border)',
              color: 'var(--clr-text-secondary)', fontSize: 10, fontFamily: 'monospace',
              padding: '3px 7px', borderRadius: 3, outline: 'none', textAlign: 'center', flexShrink: 0,
            }}
          />
          <span style={{ color: 'var(--clr-border-faint)', fontSize: 10, flexShrink: 0 }}>→</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <TypeDropdown
              value={newExtType}
              types={types}
              onChange={(id) => setNewExtType(id)}
              placeholder="— select type —"
            />
          </div>
          {newExt.trim() && newExtType ? (
            <button type="button" onClick={handleAddRule} style={{ ...BTN_LINK, fontSize: 10 }}>+ Add</button>
          ) : null}
        </div>
      </div>

      <div>
        <div style={FL}>Fallback type</div>
        <TypeDropdown
          value={defaultType}
          types={types}
          onChange={handleDefaultTypeChange}
          allowNone
          noneLabel="None (unassigned)"
          placeholder="None (unassigned)"
        />
        <div style={FH}>Used when no extension rule matches and the project has no override.</div>
      </div>
    </div>
  )
}

// ── PROJECTS editor (uniform assignment rows) ───────────────────────────────

function ProjectsEditor({ folder, assignments, projects, allTagNames, onAssignmentsChange }: {
  folder: WatchFolder
  assignments: ProjectWatchFolder[]
  projects: Project[]
  allTagNames: string[]
  onAssignmentsChange: (updated: ProjectWatchFolder[]) => void
}) {
  const [addingProject, setAddingProject] = useState('')

  const unassigned = projects.filter((p) => !assignments.find((a) => a.projectId === p.id))

  async function handleAdd() {
    if (!addingProject) return
    const created = await api.assignFolderToProject(folder.id, addingProject, [])
    onAssignmentsChange([...assignments, created])
    setAddingProject('')
  }

  async function handleRemove(assignmentId: string) {
    const asgn = assignments.find((a) => a.id === assignmentId)
    if (!asgn) return
    await api.unassignFolderFromProject(folder.id, asgn.projectId)
    onAssignmentsChange(assignments.filter((a) => a.id !== assignmentId))
  }

  function handleUpdate(updated: ProjectWatchFolder) {
    onAssignmentsChange(assignments.map((a) => (a.id === updated.id ? updated : a)))
  }

  return (
    <div>
      {assignments.length === 0 && (
        <p style={{ fontSize: 12, color: 'var(--color-text-tertiary)', fontStyle: 'italic', marginBottom: 8 }}>
          Detected files are added to every project listed here. Assign at least one project for this watcher to have any effect.
        </p>
      )}
      {assignments.map((asgn) => (
        <WatcherAssignmentRow
          key={asgn.id}
          assignment={asgn}
          project={projects.find((p) => p.id === asgn.projectId)}
          allTagNames={allTagNames}
          onRemove={() => handleRemove(asgn.id)}
          onUpdate={handleUpdate}
        />
      ))}

      {unassigned.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0' }}>
          <select
            value={addingProject}
            onChange={(e) => setAddingProject(e.target.value)}
            style={{ flex: 1, background: 'var(--clr-bg-base)', border: '1px solid var(--clr-border)', color: 'var(--clr-text-micro)', fontSize: 11, padding: '5px 9px', borderRadius: 4, outline: 'none', cursor: 'pointer' }}
          >
            <option value="">+ Assign a project to this watcher…</option>
            {unassigned.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {addingProject && <button onClick={handleAdd} style={BTN_LINK}>Add</button>}
        </div>
      )}

      {assignments.length > 0 && unassigned.length === 0 && (
        <p style={{ marginTop: 4, fontSize: 11, color: 'var(--clr-text-micro)', fontStyle: 'italic' }}>All projects are assigned.</p>
      )}
    </div>
  )
}

// ── Last triggered footer ───────────────────────────────────────────────────

function formatEventTime(ts: number): string {
  const now = new Date()
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  if (d.toDateString() === now.toDateString()) return `today ${hh}:${mm}`
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return `yesterday ${hh}:${mm}`
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}. ${hh}:${mm}`
}

// ── Main component ──────────────────────────────────────────────────────────

interface Props {
  folder: WatchFolder
  folders: WatchFolder[]
  assignments: ProjectWatchFolder[]
  projects: Project[]
  allTagNames: string[]
  onUpdate: (updated: WatchFolder) => void
  onAssignmentsChange: (updated: ProjectWatchFolder[]) => void
  onToggleEnabled: (val: boolean) => void
  onDeleteRequest: () => void
}

const CARD_ORDER: CardId[] = ['when', 'classify', 'projects']

export function WatcherDetailPane({
  folder, folders, assignments, projects, allTagNames,
  onUpdate, onAssignmentsChange, onToggleEnabled, onDeleteRequest,
}: Props) {
  const { types } = useTypeStore()
  const [expandedCard, setExpandedCard] = usePreservedState<CardId | null>('watcher:expandedCard', null)
  const [dryRunResult, setDryRunResult] = useState<WatcherDryRunResult | null>(null)
  const [lastEvent, setLastEvent] = useState<WatcherEvent | null | undefined>(undefined)
  const headerRefs = useRef<Partial<Record<CardId, HTMLButtonElement | null>>>({})
  const scroll = usePreservedScroll<HTMLDivElement>('watcher:detailScroll', true)

  const typeIdToName = useMemo(() => Object.fromEntries(types.map((t) => [t.id, t.name])), [types])

  // Collapse cards and clear dry-run annotation when switching watchers
  // (not on a mount that restored the expanded card from the session cache)
  useEffectOnDepChange(() => {
    setExpandedCard(null)
    setDryRunResult(null)
  }, [folder.id])

  // Last-triggered footer (refreshed when the watcher fires)
  const loadLastEventRef = useRef<() => void>(() => {})
  useEffect(() => {
    let stale = false
    function load() {
      api.getWatcherEventsByFolder(folder.id, { limit: 1 }).then((events) => {
        if (!stale) setLastEvent(events[0] ?? null)
      })
    }
    loadLastEventRef.current = load
    setLastEvent(undefined)
    load()
    return () => { stale = true }
  }, [folder.id])
  // One refresh per coalesced batch (limit-1 query; covers all event types)
  useInvalidation(['watcherEvent'], () => loadLastEventRef.current())

  const status = watcherStatus(folder, assignments)
  const summary = buildWatcherSummary(folder, assignments, projects, typeIdToName)
  const displayLabel = folderDisplayLabel(folder)

  const enabledAssignments = assignments.filter((a) => a.enabled)
  const classifyRules = Object.keys(folder.extensionTypes).length

  // ── Card summaries / warnings ────────────────────────────────────────────

  const whenSummary = [
    displayLabel,
    folder.extensions.length > 0 ? folder.extensions.join(', ') : 'all types',
    `depth ${folder.depth}`,
    ...(folder.blacklist.length > 0 ? [`${folder.blacklist.length} ignored`] : []),
  ].join(' · ')

  const classifySummary = classifyRules > 0
    ? `${classifyRules} extension rule${classifyRules !== 1 ? 's' : ''} · fallback ${folder.defaultType ? (typeIdToName[folder.defaultType] ?? folder.defaultType) : 'none'}`
    : folder.defaultType
      ? `No extension rules · fallback ${typeIdToName[folder.defaultType] ?? folder.defaultType}`
      : 'No rules — type stays unassigned unless a project overrides'

  const projectsSummary = (() => {
    if (assignments.length === 0) return 'No projects assigned'
    const names = enabledAssignments
      .slice(0, 2)
      .map((a) => projects.find((p) => p.id === a.projectId)?.name ?? '…')
    const extra = enabledAssignments.length - names.length
    const off = assignments.length - enabledAssignments.length
    const parts = [names.join(', ') + (extra > 0 ? ` +${extra} more` : '')]
    if (off > 0) parts.push(`${off} off`)
    return parts.filter(Boolean).join(' · ') || 'No active projects'
  })()

  const projectsWarning = enabledAssignments.length === 0
    ? (assignments.length === 0 ? 'does nothing — assign a project' : 'all assignments are off')
    : null

  // ── Dry-run annotations on the WHEN / PROJECTS cards ─────────────────────

  function dryAnnotation(card: CardId): React.ReactNode | null {
    if (!dryRunResult) return null
    if (card === 'when') {
      return dryRunResult.passesFilter
        ? <span style={{ fontSize: 10, color: 'var(--clr-status-active)' }}>✓ pass</span>
        : <span style={{ fontSize: 10, color: 'var(--clr-accent-warn)' }}>✕ blocked</span>
    }
    if (card === 'projects' && dryRunResult.passesFilter) {
      return <span style={{ fontSize: 10, color: 'var(--clr-accent-info)' }}>{dryRunResult.projects.length} matched</span>
    }
    return null
  }

  // ── Keyboard navigation between card headers ─────────────────────────────

  function handleHeaderKeyDown(e: React.KeyboardEvent, id: CardId) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const idx = CARD_ORDER.indexOf(id)
    const next = e.key === 'ArrowDown'
      ? CARD_ORDER[Math.min(idx + 1, CARD_ORDER.length - 1)]
      : CARD_ORDER[Math.max(idx - 1, 0)]
    headerRefs.current[next]?.focus()
  }

  function toggleCard(id: CardId) {
    setExpandedCard((prev) => (prev === id ? null : id))
  }

  // ── Status badge ──────────────────────────────────────────────────────────

  const badge = {
    active: { text: 'Active', color: 'var(--clr-status-active)' },
    paused: { text: 'Paused', color: 'var(--clr-text-dim)' },
    inert: { text: 'Active · no projects', color: 'var(--clr-accent-warn)' },
  }[status]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>

      {/* ── Header ── */}
      <div style={{ padding: '12px 16px 10px', borderBottom: '1px solid var(--clr-border)', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{
            fontSize: 12, fontWeight: 700, color: 'var(--clr-text-primary)', fontFamily: 'monospace',
            flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }} title={folder.path}>
            {folder.path}
          </span>
          <button onClick={() => api.showInFolder(folder.path)} style={{ ...BTN_LINK, fontSize: 10 }}>
            Open ↗
          </button>
          <span style={{
            fontSize: 10, fontWeight: 500, padding: '2px 6px', borderRadius: 99, flexShrink: 0,
            border: '1px solid', color: badge.color,
            borderColor: `color-mix(in srgb, ${badge.color} 30%, transparent)`,
            background: `color-mix(in srgb, ${badge.color} 8%, transparent)`,
          }}>
            {status === 'inert' && '⚠ '}{badge.text}
          </span>
          <ToggleSwitch checked={folder.enabled} onChange={onToggleEnabled} label="Watcher enabled" />
        </div>

        {/* Live plain-language summary */}
        <p style={{ fontSize: 12, color: 'var(--clr-text-secondary)', margin: '10px 0 0', lineHeight: 1.5 }}>
          {summary.map((seg, i) =>
            seg.emphasis
              ? <strong key={i} style={{ color: 'var(--clr-text-primary)', fontWeight: 600 }}>{seg.text}</strong>
              : <React.Fragment key={i}>{seg.text}</React.Fragment>,
          )}
        </p>
      </div>

      {/* ── Dry-run bar ── */}
      <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--clr-border)', flexShrink: 0 }}>
        <WatcherDryRunBar
          folder={folder}
          assignments={assignments}
          projects={projects}
          onResult={setDryRunResult}
          compact
        />
      </div>

      {/* ── Pipeline ── */}
      <div ref={scroll.ref} onScroll={scroll.onScroll} style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column' }}>
        <PipelineCard
          id="when"
          label="When"
          icon="⊙"
          summary={whenSummary}
          annotation={dryAnnotation('when')}
          expanded={expandedCard === 'when'}
          onToggle={() => toggleCard('when')}
          headerRef={(el) => { headerRefs.current.when = el }}
          onHeaderKeyDown={(e) => handleHeaderKeyDown(e, 'when')}
        >
          <WhenEditor folder={folder} folders={folders} onUpdate={onUpdate} />
        </PipelineCard>

        <Connector />

        <PipelineCard
          id="classify"
          label="Classify"
          icon="⊶"
          summary={classifySummary}
          expanded={expandedCard === 'classify'}
          onToggle={() => toggleCard('classify')}
          headerRef={(el) => { headerRefs.current.classify = el }}
          onHeaderKeyDown={(e) => handleHeaderKeyDown(e, 'classify')}
        >
          <ClassifyEditor folder={folder} onUpdate={onUpdate} />
        </PipelineCard>

        <Connector />

        <PipelineCard
          id="projects"
          label="Add to projects"
          icon="⊞"
          summary={projectsSummary}
          warning={projectsWarning}
          annotation={dryAnnotation('projects')}
          expanded={expandedCard === 'projects'}
          onToggle={() => toggleCard('projects')}
          headerRef={(el) => { headerRefs.current.projects = el }}
          onHeaderKeyDown={(e) => handleHeaderKeyDown(e, 'projects')}
        >
          <ProjectsEditor
            folder={folder}
            assignments={assignments}
            projects={projects}
            allTagNames={allTagNames}
            onAssignmentsChange={onAssignmentsChange}
          />
        </PipelineCard>

        {/* ── Footer: last triggered + delete ── */}
        <div style={{
          marginTop: 16, paddingTop: 10, borderTop: '1px solid var(--clr-border)',
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <span style={{ fontSize: 11, color: 'var(--clr-text-micro)', flex: 1 }}>
            {lastEvent === undefined
              ? ''
              : lastEvent === null
                ? 'Never triggered'
                : <>Last triggered {formatEventTime(lastEvent.createdAt)} · {lastEvent.fileName}</>}
          </span>
          <button onClick={onDeleteRequest} className="btn-danger px-3 py-1.5 text-xs">
            Delete watcher
          </button>
        </div>
      </div>
    </div>
  )
}
