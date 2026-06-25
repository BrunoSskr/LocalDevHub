// Internal change bus between database.ts and the broadcaster.
// database.ts emits here after every successful commit and never touches
// webContents; dataBroadcaster.ts is the only subscriber and owns delivery.
// Design: audit/live-updates-design.md §2.

import { EventEmitter } from 'events'
import type { DataChange, DataOp, DataOrigin, EntityType } from '../../src/types/dataEvents'

export const dataBus = new EventEmitter()

// better-sqlite3 is fully synchronous, so a simple module variable gives us
// caller-scoped origin without async-context machinery.
let currentOrigin: DataOrigin = 'ipc'

export function runWithOrigin<T>(origin: DataOrigin, fn: () => T): T {
  const prev = currentOrigin
  currentOrigin = origin
  try {
    return fn()
  } finally {
    currentOrigin = prev
  }
}

// Mass operations (data import) reload all windows instead of emitting;
// suppress so the import's individual writes don't flood the bus.
let suppressed = false

export function suppressDataEvents<T>(fn: () => T): T {
  const prev = suppressed
  suppressed = true
  try {
    return fn()
  } finally {
    suppressed = prev
  }
}

/**
 * Emit a data change. Call ONLY after the write has committed — never inside
 * a db.transaction() body (emit after the wrapper call returns).
 */
export function emitDataChanged(
  entity: EntityType,
  op: DataOp,
  payload: { records?: unknown[]; ids?: string[] },
): void {
  if (suppressed) return
  const change: DataChange = { entity, op, ...payload, origin: currentOrigin }
  dataBus.emit('change', change)
}
