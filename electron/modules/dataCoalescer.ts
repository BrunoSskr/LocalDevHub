// Pure coalescing core for the data-change broadcaster: buffers changes for
// one flush window, merges ops per (entity, id), hydrates heavyweight records
// at flush time, and hands one DataChangedBatch to the sender. No Electron
// imports — dataBroadcaster.ts provides the timer host and the send function.
// Design: audit/live-updates-design.md §3.

import type { DataChange, DataChangedBatch, DataOp, DataOrigin, EntityType } from '../../src/types/dataEvents'

// Entities whose emit sites pass ids and whose records are fetched once, in
// final state, at flush time.
const HYDRATE_ENTITIES = new Set<EntityType>(['resource'])

// A single coalesced change degrades from records to ids + bulk beyond this
// record count (receivers refetch instead of patching) to bound IPC payloads.
const MAX_RECORDS_PER_CHANGE = 100

// Flush early (without waiting out the window) beyond this many pending
// entries, to bound memory and latency during watcher mega-bursts.
export const MAX_PENDING = 500

export const FLUSH_MS = 75

interface PendingEntry {
  op: DataOp
  record?: unknown
  origin: DataOrigin
}

/** created+updated→created(final) · created+deleted→drop · updated+deleted→deleted */
export function mergeOps(prev: DataOp, next: DataOp): DataOp | null {
  if (prev === 'created' && next === 'updated') return 'created'
  if (prev === 'created' && next === 'deleted') return null
  if (next === 'deleted') return 'deleted'
  return next === 'created' ? 'created' : prev === 'deleted' ? 'created' : prev
}

function entryId(change: DataChange, record: unknown): string {
  const r = record as { id?: string; name?: string }
  return r?.id ?? r?.name ?? `?:${change.entity}`
}

export interface CoalescerHost {
  /** Fetch the final record for a hydratable entity id; null = vanished, drop. */
  hydrate: (entity: EntityType, id: string) => unknown | null
  send: (batch: DataChangedBatch) => void
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
  now: () => number
}

export class DataCoalescer {
  private pending = new Map<EntityType, Map<string, PendingEntry>>()
  private pendingCount = 0
  private timer: unknown = null
  private seq = 0

  constructor(private host: CoalescerHost) {}

  add(change: DataChange): void {
    const byId = this.pending.get(change.entity) ?? new Map<string, PendingEntry>()
    this.pending.set(change.entity, byId)

    const items: Array<{ id: string; record?: unknown }> =
      change.records?.map((r) => ({ id: entryId(change, r), record: r })) ??
      change.ids?.map((id) => ({ id })) ??
      []

    for (const { id, record } of items) {
      const prev = byId.get(id)
      if (!prev) {
        byId.set(id, { op: change.op, record, origin: change.origin })
        this.pendingCount++
        continue
      }
      const merged = mergeOps(prev.op, change.op)
      if (merged === null) {
        byId.delete(id)
        this.pendingCount--
      } else {
        byId.set(id, { op: merged, record: record ?? prev.record, origin: change.origin })
      }
    }

    if (this.pendingCount >= MAX_PENDING) {
      this.flush()
      return
    }
    if (this.timer === null && this.pendingCount > 0) {
      this.timer = this.host.setTimer(() => this.flush(), FLUSH_MS)
    }
  }

  flush(): void {
    if (this.timer !== null) {
      this.host.clearTimer(this.timer)
      this.timer = null
    }
    if (this.pendingCount === 0) return

    const changes: DataChange[] = []
    for (const [entity, byId] of this.pending) {
      const byOp = new Map<DataOp, Array<{ id: string; record?: unknown; origin: DataOrigin }>>()
      for (const [id, entry] of byId) {
        const list = byOp.get(entry.op) ?? []
        byOp.set(entry.op, list)
        list.push({ id, record: entry.record, origin: entry.origin })
      }

      for (const [op, entries] of byOp) {
        const origin = entries[entries.length - 1].origin
        if (op === 'deleted') {
          changes.push({ entity, op, ids: entries.map((e) => e.id), origin })
          continue
        }
        if (entries.length > MAX_RECORDS_PER_CHANGE) {
          changes.push({ entity, op, ids: entries.map((e) => e.id), bulk: true, origin })
          continue
        }
        if (HYDRATE_ENTITIES.has(entity)) {
          const records = entries
            .map((e) => this.host.hydrate(entity, e.id))
            .filter((r): r is NonNullable<typeof r> => r != null)
          if (records.length > 0) changes.push({ entity, op, records, origin })
          continue
        }
        const records = entries.map((e) => e.record).filter((r) => r !== undefined)
        if (records.length === entries.length) {
          changes.push({ entity, op, records, origin })
        } else {
          // ids-only signal entities (projectTag/groupTag scopes, watcherEvent)
          changes.push({ entity, op, ids: entries.map((e) => e.id), origin })
        }
      }
    }

    this.pending.clear()
    this.pendingCount = 0

    if (changes.length === 0) return
    this.host.send({ seq: ++this.seq, ts: this.host.now(), changes })
  }
}
