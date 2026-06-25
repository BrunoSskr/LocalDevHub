// Electron host for the data-change pipeline: subscribes to the dataBus,
// feeds the coalescer, and delivers each flushed batch to every window.
// No windows → the send loop is a natural no-op (no queueing; a window that
// loads later does fresh initial fetches). Design: audit/live-updates-design.md §3.

import { BrowserWindow } from 'electron'
import { dataBus } from './dataBus'
import { DataCoalescer } from './dataCoalescer'
import { getResourceById } from './database'
import type { DataChange, DataChangedBatch, EntityType } from '../../src/types/dataEvents'

export function initDataBroadcaster(): void {
  const coalescer = new DataCoalescer({
    hydrate: (entity: EntityType, id: string) =>
      entity === 'resource' ? getResourceById(id) : null,
    send: (batch: DataChangedBatch) => {
      for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed()) w.webContents.send('data:changed', batch)
      }
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
  })

  dataBus.on('change', (change: DataChange) => coalescer.add(change))
}
