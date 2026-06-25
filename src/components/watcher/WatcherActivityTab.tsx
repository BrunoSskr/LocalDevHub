import React, { useEffect, useMemo, useState } from 'react'
import { usePreservedState, usePreservedScroll } from '../../hooks/usePreservedPageState'
import type { WatcherEvent, WatchFolder, Project, ProjectWatchFolder, ResourceTypeDefinition, WatcherRuleTier } from '../../types'
import { api } from '../../utils/ipc'
import { useInvalidation } from '../../utils/dataEvents'
import { useUIStore } from '../../store/uiStore'
import { useWatcherStore } from '../../store/watcherStore'
import { useTypeStore } from '../../store/typeStore'
import { ProjectChip } from '../projects/ProjectCard'
import { FolderIcon, ExternalLinkIcon, ArrowRightIcon } from '../common/Icon'

type EventType = WatcherEvent['eventType']

// ── Grouping windows ────────────────────────────────────────────────────────
// Per-project rows for one physical drop are inserted in a sync loop, so their
// created_at can differ by a millisecond or two; this window absorbs that jitter
// when collapsing a single file's multi-project fan-out.
const FANOUT_WINDOW_MS = 1500
// Distinct files sharing folder + event_type + target project whose timestamps
// are within this gap of each other collapse into one batch-burst group.
const BATCH_WINDOW_MS = 2000

// ── Event-type presentation ─────────────────────────────────────────────────
// Colours reuse existing skin tokens (no new tokens introduced): added=success,
// moved/missing=warn, tags_merged=merge/accent, removed=danger (stays red in
// every skin via --clr-accent-danger).
const EVENT_COLOR: Record<EventType, string> = {
  added:       'var(--clr-status-active)',
  moved:       'var(--clr-accent-warn)',
  tags_merged: 'var(--c-group)',
  missing:     'var(--clr-accent-warn)',
  removed:     'var(--clr-accent-danger)',
}

const EVENT_LABEL: Record<EventType, string> = {
  added: 'Added',
  moved: 'Moved',
  tags_merged: 'Merged',
  missing: 'Missing',
  removed: 'Removed',
}

const EVENT_ORDER: EventType[] = ['added', 'moved', 'tags_merged', 'missing', 'removed']

function EventGlyph({ type, size = 14 }: { type: EventType; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (type) {
    case 'added':       return <svg {...common}><path d="M20 6 9 17l-5-5" /></svg>
    case 'moved':       return <svg {...common}><path d="M8 7h12m0 0-4-4m4 4-4 4M16 17H4m0 0 4 4m-4-4 4-4" /></svg>
    case 'tags_merged': return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>
    case 'missing':     return <svg {...common}><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
    case 'removed':     return <svg {...common}><path d="M18 6 6 18M6 6l12 12" /></svg>
  }
}

// ── Time / path helpers ─────────────────────────────────────────────────────

function pad2(n: number): string { return String(n).padStart(2, '0') }

function formatHHMM(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function formatPrecise(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

// Local-midnight epoch for a timestamp — the numeric day-bucket key. Computed
// straight from the numeric created_at so dividers never re-parse a formatted
// string (the old INVALID DATE source).
function startOfDay(ts: number): number {
  const d = new Date(ts); d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function formatDayDivider(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return 'Unknown date'
  const d = new Date(ts); d.setHours(0, 0, 0, 0)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const diff = Math.round((today.getTime() - d.getTime()) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return new Date(ts).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

function extOf(filePath: string): string {
  const base = filePath.replace(/\\/g, '/').split('/').pop() || filePath
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot).toLowerCase() : ''
}

function folderName(folder: WatchFolder | undefined, notes: Record<string, unknown>): string {
  if (folder) return folder.label || folder.path.replace(/\\/g, '/').split('/').pop() || folder.path
  if (typeof notes.folderLabel === 'string' && notes.folderLabel) return notes.folderLabel
  return 'watcher'
}

// Parsed watcher_events.notes. groupId / ruleTier are Phase-B additions and are
// optional everywhere — legacy events lack them and fall back to heuristics. The
// index signature keeps the many other ad-hoc keys (typeApplied, tagsApplied, …)
// accessible and assignable to Record<string, unknown> consumers.
interface WatcherEventNotes {
  groupId?: string
  ruleTier?: WatcherRuleTier
  [key: string]: unknown
}

function parseNotes(raw: string): WatcherEventNotes {
  try { return JSON.parse(raw) as WatcherEventNotes } catch { return {} }
}

function typeName(types: ResourceTypeDefinition[], id: string | null | undefined): string {
  if (!id || id === 'unassigned') return 'unassigned'
  return types.find((t) => t.id === id)?.name ?? id
}

// Human phrasing for a cascade tier — single-sourced so authoritative
// (notes.ruleTier) and inferred (reconstructed) rule lines read identically.
function formatRuleTier(tier: WatcherRuleTier, ext: string): string {
  switch (tier) {
    case 'assignment-extension': return `${ext} → project override`
    case 'assignment-default':   return 'project default'
    case 'folder-extension':     return `${ext} → folder rule`
    case 'folder-default':       return 'folder default'
    case 'none':                 return 'no rule matched · fallback'
  }
}

// Re-run the main-process resolveType cascade against *current* config to infer
// the tier for legacy events that predate notes.ruleTier. Mirrors
// resolveTypeWithProvenance() in electron/modules/watcher.ts.
function reconstructTier(folder: WatchFolder, assignment: ProjectWatchFolder, ext: string): WatcherRuleTier {
  if (ext && assignment.extensionTypes[ext]) return 'assignment-extension'
  if (assignment.defaultType) return 'assignment-default'
  if (ext && folder.extensionTypes[ext]) return 'folder-extension'
  if (folder.defaultType) return 'folder-default'
  return 'none'
}

// Prefer the recorded tier; fall back to reconstruction (flagged inferred) for
// legacy events. `inferred` drives the "reconstructed from current config" caption.
function ruleLabel(
  notes: WatcherEventNotes,
  folder: WatchFolder | undefined,
  assignment: ProjectWatchFolder | undefined,
  ext: string,
): { text: string; inferred: boolean } {
  if (notes.ruleTier) return { text: formatRuleTier(notes.ruleTier, ext), inferred: false }
  if (!folder || !assignment) return { text: 'configuration changed', inferred: true }
  return { text: formatRuleTier(reconstructTier(folder, assignment, ext), ext), inferred: true }
}

// ── Grouping (two deterministic axes) ───────────────────────────────────────

// A physical watch-time event. Rows are grouped exactly by notes.groupId when
// present; legacy rows lacking it fall back to file_path + event_type +
// FANOUT_WINDOW_MS + distinct project_id. A unit is `multi` (→ N projects) only
// when it spans more than one distinct project.
interface FanoutUnit {
  key: string
  events: WatcherEvent[]
  primary: WatcherEvent
  createdAt: number
  folderId: string
  eventType: EventType
  filePath: string
  fileName: string
  multi: boolean
}

type RenderUnit =
  | { kind: 'row'; id: string; createdAt: number; unit: FanoutUnit }
  | { kind: 'batch'; id: string; units: FanoutUnit[]; createdAt: number; folderId: string; projectId: string; eventType: EventType }

function toUnit(group: WatcherEvent[]): FanoutUnit {
  const primary = group[0]
  return {
    key: primary.id,
    events: group,
    primary,
    createdAt: primary.createdAt,
    folderId: primary.folderId,
    eventType: primary.eventType,
    filePath: primary.filePath,
    fileName: primary.fileName,
    multi: new Set(group.map((e) => e.projectId)).size > 1,
  }
}

// Axis 1 — project fan-out. Authoritative path: rows sharing notes.groupId are
// one file event. Legacy path: rows without a groupId fall back to the contiguous
// (newest-first) file_path + event_type + FANOUT_WINDOW_MS heuristic, where a
// repeated project_id breaks the group so a genuine re-drop is never absorbed.
function fanOut(events: WatcherEvent[]): FanoutUnit[] {
  const sorted = [...events].sort((a, b) => b.createdAt - a.createdAt)
  const units: FanoutUnit[] = []

  const byGroup = new Map<string, WatcherEvent[]>()
  const legacy: WatcherEvent[] = []
  for (const e of sorted) {
    const gid = parseNotes(e.notes).groupId
    if (gid) {
      const bucket = byGroup.get(gid)
      if (bucket) bucket.push(e); else byGroup.set(gid, [e])
    } else {
      legacy.push(e)
    }
  }
  for (const group of byGroup.values()) units.push(toUnit(group))

  let i = 0
  while (i < legacy.length) {
    const anchor = legacy[i]
    const group = [anchor]
    const seenProjects = new Set([anchor.projectId])
    let j = i + 1
    while (j < legacy.length) {
      const e = legacy[j]
      if (e.filePath !== anchor.filePath || e.eventType !== anchor.eventType) break
      if (anchor.createdAt - e.createdAt > FANOUT_WINDOW_MS) break
      if (seenProjects.has(e.projectId)) break
      group.push(e); seenProjects.add(e.projectId); j++
    }
    units.push(toUnit(group))
    i = j
  }

  // groupId units and legacy units are interleaved by time — re-sort so batch
  // adjacency and day bucketing downstream stay newest-first.
  units.sort((a, b) => b.createdAt - a.createdAt)
  return units
}

// Axis 2 — batch burst, applied after fan-out. Only single-target units batch
// (the header names one project). Key: folder_id ⊕ event_type ⊕ project_id,
// consecutive within BATCH_WINDOW_MS.
function batchGroup(units: FanoutUnit[]): RenderUnit[] {
  const out: RenderUnit[] = []
  let i = 0
  while (i < units.length) {
    const u = units[i]
    if (u.multi) { out.push({ kind: 'row', id: u.primary.id, createdAt: u.createdAt, unit: u }); i++; continue }
    const pid = u.primary.projectId
    const run = [u]
    let j = i + 1
    while (j < units.length) {
      const v = units[j]
      if (v.multi) break
      if (v.folderId !== u.folderId || v.eventType !== u.eventType || v.primary.projectId !== pid) break
      if (run[run.length - 1].createdAt - v.createdAt > BATCH_WINDOW_MS) break
      run.push(v); j++
    }
    if (run.length >= 2) {
      out.push({ kind: 'batch', id: `batch:${u.primary.id}`, units: run, createdAt: run[0].createdAt, folderId: u.folderId, projectId: pid, eventType: u.eventType })
      i = j
    } else {
      out.push({ kind: 'row', id: u.primary.id, createdAt: u.createdAt, unit: u }); i++
    }
  }
  return out
}

// ── Shared lookups passed to subcomponents ──────────────────────────────────

interface Ctx {
  folders: WatchFolder[]
  projects: Project[]
  assignments: ProjectWatchFolder[]
  types: ResourceTypeDefinition[]
  openResource: (projectId: string, resourceId: string) => void
}

// ── Type pill ───────────────────────────────────────────────────────────────

function TypePill({ label, muted }: { label: string; muted: boolean }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', fontSize: 11, padding: '2px 8px',
      borderRadius: 5, background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)',
      color: muted ? 'var(--clr-text-muted)' : 'var(--clr-text-primary)', whiteSpace: 'nowrap', flexShrink: 0,
    }}>
      {label}
    </span>
  )
}

// ── Expanded panel ──────────────────────────────────────────────────────────

function KV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt style={{ color: 'var(--clr-text-muted)' }}>{label}</dt>
      <dd style={{ margin: 0, color: 'var(--clr-text-secondary)', minWidth: 0, wordBreak: 'break-word' }}>{children}</dd>
    </>
  )
}

function ActionButtons({ onOpen, filePath }: { onOpen?: () => void; filePath: string }) {
  return (
    <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
      {onOpen && (
        <button onClick={onOpen} className="btn-primary px-3 py-1.5 text-xs font-medium flex items-center gap-1.5" style={{ borderRadius: 'var(--border-radius-md)' }}>
          <ExternalLinkIcon size={12} /> Open in DevHub
        </button>
      )}
      <button
        onClick={() => api.showInFolder(filePath)}
        className="px-3 py-1.5 text-xs flex items-center gap-1.5"
        style={{ borderRadius: 'var(--border-radius-md)', border: '1px solid var(--clr-border)', background: 'var(--clr-bg-surface)', color: 'var(--clr-text-secondary)' }}
      >
        <FolderIcon size={12} /> Reveal in Explorer
      </button>
    </div>
  )
}

function InferredNote({ children }: { children: React.ReactNode }) {
  return <p style={{ fontSize: 11.5, color: 'var(--clr-text-dim)', fontStyle: 'italic', marginTop: 9, marginBottom: 0 }}>{children}</p>
}

const KV_GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 18px', fontSize: 13, margin: 0 }
const NARR: React.CSSProperties = { fontSize: 14, lineHeight: 1.5, margin: '0 0 13px' }
const EM: React.CSSProperties = { color: 'var(--clr-accent-info)', fontWeight: 600 }
const MONO: React.CSSProperties = { fontFamily: "'Consolas','Cascadia Code',monospace", fontSize: 12 }

function ExpandedPanel({ unit, ctx }: { unit: FanoutUnit; ctx: Ctx }) {
  const folder = ctx.folders.find((f) => f.id === unit.folderId)
  const notes = parseNotes(unit.primary.notes)
  const watcher = folderName(folder, notes)
  const ext = extOf(unit.filePath)

  if (unit.multi) return <MultiProjectPanel unit={unit} ctx={ctx} folder={folder} watcher={watcher} ext={ext} />
  if (unit.eventType === 'tags_merged') return <MergedPanel unit={unit} ctx={ctx} watcher={watcher} />
  return <SingleProjectPanel unit={unit} ctx={ctx} folder={folder} watcher={watcher} ext={ext} />
}

function SingleProjectPanel({ unit, ctx, folder, watcher, ext }: { unit: FanoutUnit; ctx: Ctx; folder: WatchFolder | undefined; watcher: string; ext: string }) {
  const ev = unit.primary
  const notes = parseNotes(ev.notes)
  const project = ctx.projects.find((p) => p.id === ev.projectId)
  const assignment = ctx.assignments.find((a) => a.folderId === ev.folderId && a.projectId === ev.projectId)
  const applied = (notes.typeApplied as string | undefined) ?? null
  const intended = (notes.intendedType as string | undefined) ?? null
  const tags = Array.isArray(notes.tagsApplied) ? (notes.tagsApplied as string[]) : []
  const appliedName = typeName(ctx.types, applied)
  const intendedName = typeName(ctx.types, intended)
  const typesDiffer = !!intended && intended !== applied
  const rule = ruleLabel(notes, folder, assignment, ext)

  const narrative = unit.eventType === 'added'
    ? <>‹<b style={{ color: 'var(--clr-text-primary)' }}>{unit.fileName}</b>› was added by the <span style={EM}>{watcher}</span> watcher and added to <span style={EM}>{project?.name ?? ev.projectId}</span>, classified as <span style={EM}>{appliedName}</span>{typesDiffer ? ` (intended ${intendedName})` : ''}.</>
    : unit.eventType === 'moved'
    ? <><b style={{ color: 'var(--clr-text-primary)' }}>{unit.fileName}</b> moved on disk; the <span style={EM}>{watcher}</span> watcher relinked it in <span style={EM}>{project?.name ?? ev.projectId}</span>.</>
    : unit.eventType === 'missing'
    ? <>The <span style={EM}>{watcher}</span> watcher can no longer find <b style={{ color: 'var(--clr-text-primary)' }}>{unit.fileName}</b> in <span style={EM}>{project?.name ?? ev.projectId}</span>.</>
    : <>The <span style={EM}>{watcher}</span> watcher reported <b style={{ color: 'var(--clr-text-primary)' }}>{unit.fileName}</b> removed from <span style={EM}>{project?.name ?? ev.projectId}</span>.</>

  return (
    <>
      <p style={NARR}>{narrative}</p>
      <dl style={KV_GRID}>
        <KV label="File"><span style={MONO}>{ev.filePath}</span></KV>
        <KV label="Event">{EVENT_LABEL[unit.eventType]}</KV>
        {unit.eventType === 'added' && (
          <KV label="Type">{typesDiffer ? <>{intendedName}<span style={{ color: 'var(--clr-text-dim)', margin: '0 7px' }}>→</span>{appliedName}</> : appliedName}</KV>
        )}
        {unit.eventType === 'added' && <KV label="Tags">{tags.length ? tags.join(', ') : 'none'}</KV>}
        <KV label="Project">{project ? <ProjectChip name={project.name} color={project.color} onClick={(e) => e.preventDefault()} /> : ev.projectId}</KV>
        <KV label="Watcher">{watcher}</KV>
        <KV label="Time">{formatPrecise(ev.createdAt)}</KV>
      </dl>
      {unit.eventType === 'added' && <InferredNote>Rule: {rule.text}{rule.inferred ? ' — reconstructed from current folder & project config.' : ''}</InferredNote>}
      <ActionButtons onOpen={ev.resourceId ? () => ctx.openResource(ev.projectId, ev.resourceId!) : undefined} filePath={ev.filePath} />
    </>
  )
}

function MultiProjectPanel({ unit, ctx, folder, watcher, ext }: { unit: FanoutUnit; ctx: Ctx; folder: WatchFolder | undefined; watcher: string; ext: string }) {
  // Set during the per-project map below; read after it in JSX order to decide
  // whether to show the "reconstructed from current config" caption.
  let anyInferred = false
  return (
    <>
      <p style={NARR}>
        <b style={{ color: 'var(--clr-text-primary)' }}>{unit.fileName}</b> was {EVENT_LABEL[unit.eventType].toLowerCase()} by the <span style={EM}>{watcher}</span> watcher to{' '}
        <span style={EM}>{unit.events.length} projects</span> — each applied its own classification.
      </p>
      <dl style={KV_GRID}>
        <KV label="File"><span style={MONO}>{unit.filePath}</span></KV>
        <KV label="Event">{EVENT_LABEL[unit.eventType]}</KV>
        <KV label="Watcher">{watcher}</KV>
        <KV label="Time">{formatPrecise(unit.createdAt)}</KV>
      </dl>

      <div style={{ marginTop: 14, border: '1px solid var(--clr-border)', borderRadius: 'var(--border-radius-md)', overflow: 'hidden' }}>
        <div style={{ fontSize: 10.5, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--clr-text-micro)', padding: '8px 13px', background: 'var(--clr-bg-surface)', borderBottom: '1px solid var(--clr-border)' }}>
          Per project · type · rule · tags
        </div>
        {unit.events.map((ev) => {
          const project = ctx.projects.find((p) => p.id === ev.projectId)
          const notes = parseNotes(ev.notes)
          const applied = typeName(ctx.types, (notes.typeApplied as string | undefined) ?? null)
          const tags = Array.isArray(notes.tagsApplied) ? (notes.tagsApplied as string[]) : []
          const assignment = ctx.assignments.find((a) => a.folderId === ev.folderId && a.projectId === ev.projectId)
          const rule = ruleLabel(notes, folder, assignment, ext)
          if (rule.inferred) anyInferred = true
          return (
            <div key={ev.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 13px', borderBottom: '1px solid var(--clr-border)', fontSize: 13 }}>
              <span style={{ fontWeight: 600, width: 130, flexShrink: 0, color: 'var(--clr-text-primary)' }}>{applied}</span>
              {project ? <ProjectChip name={project.name} color={project.color} onClick={(e) => e.preventDefault()} /> : <span>{ev.projectId}</span>}
              <span style={{ color: 'var(--clr-text-dim)', fontStyle: 'italic', fontSize: 12, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rule.text}</span>
              <span style={{ color: 'var(--clr-text-muted)', fontSize: 12, whiteSpace: 'nowrap' }}>{tags.length ? tags.join(', ') : 'none'}</span>
              {ev.resourceId && (
                <button onClick={() => ctx.openResource(ev.projectId, ev.resourceId!)} className="text-xs px-2 py-1 flex-shrink-0" style={{ borderRadius: 'var(--border-radius-sm)', border: '1px solid var(--clr-border)', background: 'transparent', color: 'var(--clr-text-muted)' }}>
                  Open
                </button>
              )}
            </div>
          )
        })}
      </div>
      {anyInferred && <InferredNote>Rule column reconstructed from current project &amp; folder config.</InferredNote>}
      <ActionButtons filePath={unit.filePath} />
    </>
  )
}

function MergedPanel({ unit, ctx, watcher }: { unit: FanoutUnit; ctx: Ctx; watcher: string }) {
  const ev = unit.primary
  const notes = parseNotes(ev.notes)
  const project = ctx.projects.find((p) => p.id === ev.projectId)
  const existing = Array.isArray(notes.existingTags) ? (notes.existingTags as string[]) : []
  const added = Array.isArray(notes.addedTags) ? (notes.addedTags as string[]) : []
  const final = Array.isArray(notes.finalTags) ? (notes.finalTags as string[]) : []
  const typeAction = (notes.typeAction as string | undefined) ?? 'none'
  const prevType = typeName(ctx.types, (notes.previousType as string | undefined) ?? null)
  const finalType = typeName(ctx.types, (notes.finalType as string | undefined) ?? null)

  return (
    <>
      <p style={NARR}>
        The <span style={EM}>{watcher}</span> watcher saw <b style={{ color: 'var(--clr-text-primary)' }}>{unit.fileName}</b> again in <span style={EM}>{project?.name ?? ev.projectId}</span>
        {added.length ? <> and merged {added.length} new tag{added.length !== 1 ? 's' : ''}.</> : <> and updated it.</>}
      </p>
      <dl style={KV_GRID}>
        <KV label="File"><span style={MONO}>{ev.filePath}</span></KV>
        <KV label="Event">Tags merged</KV>
        <KV label="Tags added">{added.length ? added.join(', ') : 'none'}</KV>
        <KV label="Existing tags">{existing.length ? existing.join(', ') : 'none'}</KV>
        <KV label="Final tags">{final.length ? final.join(', ') : 'none'}</KV>
        <KV label="Type">
          {typeAction === 'set' ? <>{prevType}<span style={{ color: 'var(--clr-text-dim)', margin: '0 7px' }}>→</span>{finalType}</>
            : typeAction === 'conflict' ? <span style={{ color: 'var(--clr-accent-warn)' }}>conflict — reset to unassigned (was {prevType})</span>
            : <>unchanged ({prevType})</>}
        </KV>
        <KV label="Project">{project ? <ProjectChip name={project.name} color={project.color} onClick={(e) => e.preventDefault()} /> : ev.projectId}</KV>
        <KV label="Watcher">{watcher}</KV>
        <KV label="Time">{formatPrecise(ev.createdAt)}</KV>
      </dl>
      <ActionButtons onOpen={ev.resourceId ? () => ctx.openResource(ev.projectId, ev.resourceId!) : undefined} filePath={ev.filePath} />
    </>
  )
}

// ── Row + batch rendering ───────────────────────────────────────────────────

function RowShell({ unit, ctx, expanded, onToggle, inBatch }: { unit: FanoutUnit; ctx: Ctx; expanded: boolean; onToggle: () => void; inBatch?: boolean }) {
  // Type pill: shared when single or all-same; "mixed types" when multi-project differ.
  const appliedTypes = unit.events.map((e) => (parseNotes(e.notes).typeApplied as string | undefined) ?? 'unassigned')
  const allSame = appliedTypes.every((t) => t === appliedTypes[0])
  const pillLabel = unit.multi && !allSame ? 'mixed types' : typeName(ctx.types, appliedTypes[0])
  const pillMuted = (unit.multi && !allSame) || pillLabel === 'unassigned'

  const project = unit.multi ? undefined : ctx.projects.find((p) => p.id === unit.primary.projectId)
  const color = EVENT_COLOR[unit.eventType]

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onClick={onToggle}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } }}
      style={{
        display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer',
        padding: inBatch ? '9px 16px 9px 44px' : '10px 16px 10px 13px',
        borderBottom: '1px solid var(--clr-border-faint)',
        borderLeft: `3px solid ${inBatch ? 'transparent' : color}`,
        background: expanded ? 'color-mix(in srgb, var(--clr-accent-info) 6%, transparent)' : 'transparent',
      }}
      onMouseEnter={(e) => { if (!expanded) e.currentTarget.style.background = 'color-mix(in srgb, var(--clr-accent-info) 5%, transparent)' }}
      onMouseLeave={(e) => { if (!expanded) e.currentTarget.style.background = 'transparent' }}
    >
      <span style={{ width: 26, height: 26, borderRadius: 6, display: 'grid', placeItems: 'center', flexShrink: 0, color, background: 'color-mix(in srgb, currentColor 16%, transparent)' }}>
        <EventGlyph type={unit.eventType} />
      </span>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--clr-text-primary)', fontSize: 13 }} title={unit.fileName}>
        {unit.fileName}
      </span>
      <TypePill label={pillLabel} muted={pillMuted} />
      {unit.multi ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, padding: '3px 9px', borderRadius: 99, border: '1px dashed color-mix(in srgb, var(--clr-accent-info) 45%, var(--clr-border))', color: 'var(--clr-accent-info)', whiteSpace: 'nowrap', flexShrink: 0 }}>
          <ArrowRightIcon size={11} /> {unit.events.length} projects
        </span>
      ) : project ? (
        <ProjectChip name={project.name} color={project.color} onClick={(e) => e.stopPropagation()} />
      ) : null}
      {!inBatch && (
        <span style={{ fontFamily: "'Consolas','Cascadia Code',monospace", fontSize: 12, color: 'var(--clr-text-dim)', whiteSpace: 'nowrap', width: 42, textAlign: 'right' }}>
          {formatHHMM(unit.createdAt)}
        </span>
      )}
      <span style={{ fontSize: 11, color: 'var(--clr-text-dim)', flexShrink: 0, transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>›</span>
    </div>
  )
}

function BatchGroup({ ru, ctx, expandedId, onToggleRow }: { ru: Extract<RenderUnit, { kind: 'batch' }>; ctx: Ctx; expandedId: string | null; onToggleRow: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const folder = ctx.folders.find((f) => f.id === ru.folderId)
  const project = ctx.projects.find((p) => p.id === ru.projectId)
  const watcherLabel = folderName(folder, parseNotes(ru.units[0].primary.notes))
  const color = EVENT_COLOR[ru.eventType]

  return (
    <div style={{ borderBottom: '1px solid var(--clr-border-faint)' }}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v) } }}
        style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', padding: '10px 16px 10px 13px', borderLeft: `3px solid ${color}` }}
        onMouseEnter={(e) => { e.currentTarget.style.background = 'color-mix(in srgb, var(--clr-accent-info) 5%, transparent)' }}
        onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
      >
        <span style={{ fontFamily: "'Consolas','Cascadia Code',monospace", fontSize: 12, fontWeight: 700, color, background: 'color-mix(in srgb, currentColor 14%, transparent)', padding: '2px 8px', borderRadius: 99, flexShrink: 0 }}>
          {ru.units.length} files
        </span>
        <span style={{ flex: 1, minWidth: 0, color: 'var(--clr-text-secondary)', fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {EVENT_LABEL[ru.eventType].toLowerCase()} by <b style={{ color: 'var(--clr-text-primary)' }}>{watcherLabel}</b>
          {project && <> → <b style={{ color: 'var(--clr-text-primary)' }}>{project.name}</b></>}
        </span>
        <span style={{ fontFamily: "'Consolas','Cascadia Code',monospace", fontSize: 12, color: 'var(--clr-text-dim)', whiteSpace: 'nowrap', width: 42, textAlign: 'right' }}>{formatHHMM(ru.createdAt)}</span>
        <span style={{ fontSize: 11, color: 'var(--clr-text-dim)', flexShrink: 0, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>›</span>
      </div>
      {open && (
        <div style={{ background: 'color-mix(in srgb, var(--clr-bg-base) 40%, transparent)', borderTop: '1px solid var(--clr-border-faint)' }}>
          {ru.units.map((u) => (
            <React.Fragment key={u.primary.id}>
              <RowShell unit={u} ctx={ctx} inBatch expanded={expandedId === u.primary.id} onToggle={() => onToggleRow(u.primary.id)} />
              {expandedId === u.primary.id && (
                <div style={{ padding: '15px 18px 17px', borderBottom: '1px solid var(--clr-border-faint)', background: 'color-mix(in srgb, var(--clr-bg-base) 35%, transparent)' }}>
                  <ExpandedPanel unit={u} ctx={ctx} />
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Count cards (status segmented control) ──────────────────────────────────

function CountCard({ type, count, active, onClick }: { type: EventType; count: number; active: boolean; onClick: () => void }) {
  const color = EVENT_COLOR[type]
  return (
    <button
      onClick={onClick}
      style={{
        flex: 1, minWidth: 84, textAlign: 'left', cursor: 'pointer',
        background: active ? 'color-mix(in srgb, var(--clr-accent-info) 12%, transparent)' : 'var(--clr-bg-surface)',
        border: `1px solid ${active ? 'var(--clr-accent-info)' : 'var(--clr-border)'}`,
        borderRadius: 6, padding: '8px 12px',
      }}
    >
      <div style={{ fontSize: 18, fontWeight: 700, color, lineHeight: 1 }}>{count}</div>
      <div style={{ fontSize: 10, color: 'var(--clr-text-micro)', marginTop: 3, textTransform: 'uppercase', letterSpacing: '.05em' }}>{EVENT_LABEL[type]}</div>
    </button>
  )
}

// ── Date range ──────────────────────────────────────────────────────────────

type RangeMode = 'today' | '7d' | '30d' | 'all' | 'custom'

function rangeBounds(mode: RangeMode, from: string, to: string): { min: number; max: number } {
  const now = new Date()
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  switch (mode) {
    case 'today': return { min: start.getTime(), max: Infinity }
    case '7d': return { min: start.getTime() - 6 * 86400000, max: Infinity }
    case '30d': return { min: start.getTime() - 29 * 86400000, max: Infinity }
    case 'custom': {
      const min = from ? new Date(from + 'T00:00:00').getTime() : -Infinity
      const max = to ? new Date(to + 'T23:59:59.999').getTime() : Infinity
      return { min, max }
    }
    default: return { min: -Infinity, max: Infinity }
  }
}

// ── Main component ──────────────────────────────────────────────────────────

const SELECT_CLASS = 'text-xs bg-gray-800 border border-gray-600 text-gray-100 px-2 py-1 cursor-pointer focus:outline-none focus:border-blue-400'

interface Props {
  folders: WatchFolder[]
  projects: Project[]
}

export function WatcherActivityTab({ folders, projects }: Props) {
  const [events, setEvents] = usePreservedState<WatcherEvent[]>('watcher:activity:events', [])
  const [expandedId, setExpandedId] = usePreservedState<string | null>('watcher:activity:expandedId', null)
  const [filterFolder, setFilterFolder] = usePreservedState('watcher:activity:filterFolder', '')
  const [filterProject, setFilterProject] = usePreservedState('watcher:activity:filterProject', '')
  const [filterStatus, setFilterStatus] = usePreservedState<'all' | EventType>('watcher:activity:filterStatus', 'all')
  const [searchFilename, setSearchFilename] = usePreservedState('watcher:activity:searchFilename', '')
  const [rangeMode, setRangeMode] = usePreservedState<RangeMode>('watcher:activity:rangeMode', 'all')
  const [customFrom, setCustomFrom] = usePreservedState('watcher:activity:customFrom', '')
  const [customTo, setCustomTo] = usePreservedState('watcher:activity:customTo', '')
  // Collapsed day sections — keyed by String(dayStart), default expanded.
  const [collapsedDays, setCollapsedDays] = usePreservedState<string[]>('watcher:activity:collapsedDays', [])

  const assignments = useWatcherStore((s) => s.assignments)
  const types = useTypeStore((s) => s.types)
  const scroll = usePreservedScroll<HTMLDivElement>('watcher:activityScroll', events.length > 0)
  const { setActivePage, selectResource, setAnimationTarget } = useUIStore()

  useEffect(() => { loadEvents() }, [])
  useInvalidation(['watcherEvent'], loadEvents)

  async function loadEvents() {
    setEvents(await api.getWatcherEvents({ limit: 200 }))
  }

  useEffect(() => { if (types.length === 0) useTypeStore.getState().fetchTypes() }, [])

  function openResource(projectId: string, resourceId: string) {
    setActivePage({ type: 'project', projectId })
    selectResource(resourceId)
    api.touchResource(resourceId)
    setAnimationTarget({ resourceId, matchedFields: [], trigger: Date.now(), fromSearch: false })
  }

  const ctx: Ctx = useMemo(() => ({ folders, projects, assignments, types, openResource }), [folders, projects, assignments, types])

  // Filters minus the status filter — used for the count cards so toggling a
  // status never zeroes the other counts.
  const baseFiltered = useMemo(() => {
    const { min, max } = rangeBounds(rangeMode, customFrom, customTo)
    const q = searchFilename.toLowerCase()
    return events.filter((e) => {
      if (e.createdAt < min || e.createdAt > max) return false
      if (filterFolder && e.folderId !== filterFolder) return false
      if (filterProject && e.projectId !== filterProject) return false
      if (q && !e.fileName.toLowerCase().includes(q)) return false
      return true
    })
  }, [events, rangeMode, customFrom, customTo, filterFolder, filterProject, searchFilename])

  const counts = useMemo(() => {
    const c: Record<EventType, number> = { added: 0, moved: 0, tags_merged: 0, missing: 0, removed: 0 }
    for (const e of baseFiltered) c[e.eventType]++
    return c
  }, [baseFiltered])

  const filtered = useMemo(
    () => (filterStatus === 'all' ? baseFiltered : baseFiltered.filter((e) => e.eventType === filterStatus)),
    [baseFiltered, filterStatus],
  )

  // Deterministic: fan-out first (project axis), then batch (file axis), then
  // bucket the resulting render units by start-of-day epoch (numeric, never a
  // re-parsed date string) and sort buckets newest-day first.
  const days = useMemo(() => {
    const units = batchGroup(fanOut(filtered))
    const map = new Map<number, { dayStart: number; eventCount: number; rows: RenderUnit[] }>()
    for (const ru of units) {
      const dayStart = Number.isFinite(ru.createdAt) ? startOfDay(ru.createdAt) : 0
      let bucket = map.get(dayStart)
      if (!bucket) { bucket = { dayStart, eventCount: 0, rows: [] }; map.set(dayStart, bucket) }
      bucket.rows.push(ru)
      bucket.eventCount += ru.kind === 'batch' ? ru.units.reduce((n, u) => n + u.events.length, 0) : ru.unit.events.length
    }
    return [...map.values()].sort((a, b) => b.dayStart - a.dayStart)
  }, [filtered])

  const anyFilter = !!filterFolder || !!filterProject || filterStatus !== 'all' || !!searchFilename || rangeMode !== 'all'

  function clearFilters() {
    setFilterFolder(''); setFilterProject(''); setFilterStatus('all'); setSearchFilename('')
    setRangeMode('all'); setCustomFrom(''); setCustomTo('')
  }

  function toggleRow(id: string) {
    setExpandedId(expandedId === id ? null : id)
  }

  function toggleDay(key: string) {
    setCollapsedDays((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  const folderOptionLabel = (f: WatchFolder) => f.label || f.path.replace(/\\/g, '/').split('/').pop() || f.path

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>

      {/* Count cards — double as the status segmented control */}
      <div style={{ display: 'flex', gap: 8, padding: '12px 16px', borderBottom: '1px solid var(--clr-border)', flexShrink: 0 }}>
        {EVENT_ORDER.map((t) => (
          <CountCard
            key={t}
            type={t}
            count={counts[t]}
            active={filterStatus === t}
            onClick={() => setFilterStatus(filterStatus === t ? 'all' : t)}
          />
        ))}
      </div>

      {/* Filter bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', borderBottom: '1px solid var(--clr-border)', flexShrink: 0, flexWrap: 'wrap' }}>
        <input
          value={searchFilename}
          onChange={(e) => setSearchFilename(e.target.value)}
          placeholder="Search filename…"
          className="text-xs bg-gray-800 border border-gray-600 text-gray-100 px-2 py-1 focus:outline-none focus:border-blue-400"
          style={{ width: 160 }}
        />
        <select value={filterFolder} onChange={(e) => setFilterFolder(e.target.value)} className={SELECT_CLASS}>
          <option value="">All watchers</option>
          {folders.map((f) => <option key={f.id} value={f.id}>{folderOptionLabel(f)}</option>)}
        </select>
        <select value={filterProject} onChange={(e) => setFilterProject(e.target.value)} className={SELECT_CLASS}>
          <option value="">All projects</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={rangeMode} onChange={(e) => setRangeMode(e.target.value as RangeMode)} className={SELECT_CLASS}>
          <option value="all">All time</option>
          <option value="today">Today</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="custom">Custom…</option>
        </select>
        {rangeMode === 'custom' && (
          <>
            <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={SELECT_CLASS} />
            <span style={{ fontSize: 11, color: 'var(--clr-text-dim)' }}>→</span>
            <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={SELECT_CLASS} />
          </>
        )}
        {anyFilter && (
          <button onClick={clearFilters} style={{ fontSize: 11, color: 'var(--clr-accent-info)', background: 'none', border: 'none', cursor: 'pointer' }}>
            Clear
          </button>
        )}
        <span style={{ fontSize: 10, color: 'var(--clr-text-micro)', marginLeft: 'auto' }}>
          {filtered.length} event{filtered.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Event list */}
      <div ref={scroll.ref} onScroll={scroll.onScroll} style={{ flex: 1, overflowY: 'auto' }}>
        {filtered.length === 0 && (
          <p style={{ padding: '32px 16px', textAlign: 'center', fontSize: 13, color: 'var(--clr-text-muted)' }}>
            {events.length === 0
              ? 'No activity yet — drop a file into a watched folder to see it here.'
              : 'No events match these filters.'}
            {events.length > 0 && anyFilter && (
              <button onClick={clearFilters} style={{ display: 'block', margin: '8px auto 0', fontSize: 12, color: 'var(--clr-accent-info)', background: 'none', border: 'none', cursor: 'pointer' }}>
                Clear filters
              </button>
            )}
          </p>
        )}

        {days.map((day) => {
          const dayK = String(day.dayStart)
          const collapsed = collapsedDays.includes(dayK)
          return (
            <div key={dayK}>
              <div
                role="button"
                tabIndex={0}
                aria-expanded={!collapsed}
                onClick={() => toggleDay(dayK)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleDay(dayK) } }}
                style={{
                  position: 'sticky', top: 0, zIndex: 1, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer',
                  padding: '9px 16px', background: 'var(--clr-bg-surface)', borderBottom: '1px solid var(--clr-border)',
                  fontSize: 11, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--clr-text-micro)',
                }}
              >
                <span style={{ fontSize: 11, color: 'var(--clr-text-dim)', flexShrink: 0, transform: collapsed ? 'none' : 'rotate(90deg)', transition: 'transform .15s' }}>›</span>
                {formatDayDivider(day.dayStart)}
                <span style={{ marginLeft: 'auto', textTransform: 'none', letterSpacing: 0, color: 'var(--clr-text-dim)' }}>
                  {day.eventCount} event{day.eventCount !== 1 ? 's' : ''}
                </span>
              </div>

              {!collapsed && day.rows.map((ru) =>
                ru.kind === 'batch' ? (
                  <BatchGroup key={ru.id} ru={ru} ctx={ctx} expandedId={expandedId} onToggleRow={toggleRow} />
                ) : (
                  <React.Fragment key={ru.id}>
                    <RowShell unit={ru.unit} ctx={ctx} expanded={expandedId === ru.id} onToggle={() => toggleRow(ru.id)} />
                    {expandedId === ru.id && (
                      <div style={{ padding: '15px 18px 17px', borderBottom: '1px solid var(--clr-border-faint)', background: 'color-mix(in srgb, var(--clr-bg-base) 35%, transparent)' }}>
                        <ExpandedPanel unit={ru.unit} ctx={ctx} />
                      </div>
                    )}
                  </React.Fragment>
                ),
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
