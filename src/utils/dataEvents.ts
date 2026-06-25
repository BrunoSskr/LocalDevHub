// Renderer side of the data-change pipeline. Subscribed once per window
// (renderer/main.tsx and renderer/overlay.tsx); components never listen to
// the IPC channel directly. Routes each batch to: (a) canonical store
// handlers (patch), (b) the invalidation registry (derived-data refetch),
// (c) the page-state mirror (drop stale fetch caches so unmounted pages
// can't replay pre-mutation snapshots). Design: audit/live-updates-design.md §4.

import { useEffect, useRef } from 'react'
import { expandEntities } from '../types/dataEvents'
import type { DataChange, DataChangedBatch, EntityType } from '../types/dataEvents'
import { usePageStateStore } from '../store/pageStateStore'

// ── Registries ────────────────────────────────────────────────────────────────

type EntityHandler = (change: DataChange) => void

const entityHandlers = new Map<EntityType, EntityHandler[]>()
const rehydrators = new Set<() => void>()

interface InvalidationReg {
  entities: EntityType[]
  refetch: () => void
}
const invalidations = new Set<InvalidationReg>()

/** Canonical-store patcher for one entity. Stores self-register at module scope. */
export function registerEntityHandler(entity: EntityType, handler: EntityHandler): void {
  const list = entityHandlers.get(entity) ?? []
  entityHandlers.set(entity, list)
  list.push(handler)
}

/** Full-refetch callback for a promoted store: run at init (warm-up) and on a
    seq discontinuity (missed data → rehydrate everything). */
export function registerRehydrate(fn: () => void): void {
  rehydrators.add(fn)
}

/** Derived-data consumers: called once per batch whose affected-entity set
    (direct entities ∪ cascade expansion) intersects `entities`. */
export function registerInvalidation(entities: EntityType[], refetch: () => void): () => void {
  const reg: InvalidationReg = { entities, refetch }
  invalidations.add(reg)
  return () => invalidations.delete(reg)
}

/** React sugar over registerInvalidation; resubscribes only when the entity
    list itself changes, not when the refetch closure does. */
export function useInvalidation(entities: EntityType[], refetch: () => void): void {
  const refetchRef = useRef(refetch)
  refetchRef.current = refetch
  const key = entities.join(',')
  useEffect(() => {
    if (entities.length === 0) return
    return registerInvalidation(entities, () => refetchRef.current())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}

// ── Sequence tracking (race rule + missed-data rehydrate) ─────────────────────

let lastSeq = 0
const touchSeq = new Map<EntityType, number>()

export function currentSeq(): number {
  return lastSeq
}

/** True if any of `entities` was affected by a batch newer than `seq`. */
export function entitiesTouchedSince(entities: EntityType[], seq: number): boolean {
  return entities.some((e) => (touchSeq.get(e) ?? 0) > seq)
}

/**
 * Race rule (design §5) for imperative store self-refetches: a completed
 * fetch always wins; if matching entities were touched while it was in
 * flight, run one trailing refetch. Loops until quiet (bounded) so constant
 * mutation can't leave the store stale. usePreservedFetch gets the same
 * guarantee structurally: its invalidation callback bumps a tick that
 * cancels and restarts the in-flight fetch.
 */
export async function fetchWithRaceGuard<T>(
  entities: EntityType[],
  fetcher: () => Promise<T>,
  apply: (result: T) => void,
): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const startSeq = currentSeq()
    apply(await fetcher())
    if (!entitiesTouchedSince(entities, startSeq)) return
  }
}

// ── Page-state cache coupling ─────────────────────────────────────────────────
// usePreservedFetch's invalidateOn handles the *mounted* case (refetch); this
// static map handles the *unmounted* case by dropping cached snapshots so a
// later remount fetches fresh instead of replaying a pre-mutation frame.
// Keys must match the cacheKey prefixes used by the hooks in src/hooks/.

const CACHE_PREFIXES: Array<{ prefix: string; entities: EntityType[] }> = [
  { prefix: 'allTags:tagStats:', entities: ['tag', 'resource'] },
  { prefix: 'allTags:multiStats:', entities: ['tag', 'resource'] },
  { prefix: 'allTags:projectTagStats:', entities: ['projectTag', 'project', 'tag'] },
  { prefix: 'allTags:projectTagNested:', entities: ['projectTag', 'project', 'tag'] },
  { prefix: 'allTags:groupTagStats:', entities: ['groupTag', 'group', 'projectTag', 'tag'] },
  { prefix: 'allTags:groupTagNested:', entities: ['groupTag', 'group', 'projectTag', 'tag'] },
  { prefix: 'types:typeResources:', entities: ['resource', 'resourceType', 'project'] },
  { prefix: 'watcher:activity:events', entities: ['watcherEvent'] },
]

function dropCaches(affected: ReadonlySet<EntityType>): void {
  const prefixes = CACHE_PREFIXES.filter((p) => p.entities.some((e) => affected.has(e))).map(
    (p) => p.prefix,
  )
  if (prefixes.length === 0) return
  const { values } = usePageStateStore.getState()
  const stale = Object.keys(values).filter((k) => prefixes.some((p) => k.startsWith(p)))
  if (stale.length > 0) usePageStateStore.getState().removeKeys(stale)
}

// ── Batch routing ─────────────────────────────────────────────────────────────

const ALL_ENTITIES: EntityType[] = [
  'resource', 'tag', 'tagCategory', 'projectTag', 'projectTagCategory',
  'groupTag', 'groupTagCategory', 'project', 'group', 'resourceType',
  'watchFolder', 'watchAssignment', 'watcherEvent',
]

function rehydrateAll(): void {
  for (const fn of rehydrators) fn()
  dropCaches(new Set(ALL_ENTITIES))
  for (const reg of invalidations) reg.refetch()
}

function handleBatch(batch: DataChangedBatch): void {
  const affected = expandEntities(batch.changes.map((c) => c.entity))
  for (const e of affected) touchSeq.set(e, batch.seq)

  // Seq discontinuity after a baseline = missed data → rehydrate everything;
  // the discontinuous batch itself is superseded by the rehydrate.
  if (lastSeq !== 0 && batch.seq !== lastSeq + 1) {
    lastSeq = batch.seq
    rehydrateAll()
    return
  }
  lastSeq = batch.seq

  for (const change of batch.changes) {
    for (const handler of entityHandlers.get(change.entity) ?? []) handler(change)
  }

  dropCaches(affected)

  for (const reg of invalidations) {
    if (reg.entities.some((e) => affected.has(e))) reg.refetch()
  }
}

// ── Init ──────────────────────────────────────────────────────────────────────

let initialized = false

/** Call exactly once per window, after all store modules are imported (their
    module-scope registrations must precede the warm-up). */
export function initDataEvents(): void {
  if (initialized) return
  initialized = true
  window.electronAPI.onDataChanged(handleBatch)
  // Warm promoted stores so consumers render from live data on first frame.
  for (const fn of rehydrators) fn()
}
