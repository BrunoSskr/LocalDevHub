import { describe, it, expect } from 'vitest'
import { DataCoalescer, MAX_PENDING } from './dataCoalescer'
import type { CoalescerHost } from './dataCoalescer'
import type { DataChange, DataChangedBatch, EntityType } from '../../src/types/dataEvents'

// Manual-clock host: flush fires only when we call the captured timer fn.
function makeHost(hydrate?: CoalescerHost['hydrate']) {
  const sent: DataChangedBatch[] = []
  let pendingTimer: (() => void) | null = null
  const host: CoalescerHost = {
    hydrate: hydrate ?? ((_entity: EntityType, id: string) => ({ id, hydrated: true })),
    send: (b) => sent.push(b),
    setTimer: (fn) => {
      pendingTimer = fn
      return fn
    },
    clearTimer: () => {
      pendingTimer = null
    },
    now: () => 1000,
  }
  return { host, sent, fire: () => pendingTimer?.() }
}

function change(partial: Partial<DataChange> & Pick<DataChange, 'entity' | 'op'>): DataChange {
  return { origin: 'ipc', ...partial }
}

describe('DataCoalescer', () => {
  it('coalesces multiple changes into one batch per flush window', () => {
    const { host, sent, fire } = makeHost()
    const c = new DataCoalescer(host)
    c.add(change({ entity: 'tag', op: 'created', records: [{ id: 't1', name: 'a' }] }))
    c.add(change({ entity: 'tag', op: 'created', records: [{ id: 't2', name: 'b' }] }))
    c.add(change({ entity: 'tagCategory', op: 'deleted', ids: ['c1'] }))
    expect(sent).toHaveLength(0)
    fire()
    expect(sent).toHaveLength(1)
    expect(sent[0].changes).toHaveLength(2)
    const tagChange = sent[0].changes.find((ch) => ch.entity === 'tag')!
    expect(tagChange.records).toHaveLength(2)
  })

  it('merges ops per id: created+updated→created(final), updated+deleted→deleted', () => {
    const { host, sent, fire } = makeHost()
    const c = new DataCoalescer(host)
    c.add(change({ entity: 'tag', op: 'created', records: [{ id: 't1', name: 'old' }] }))
    c.add(change({ entity: 'tag', op: 'updated', records: [{ id: 't1', name: 'new' }] }))
    c.add(change({ entity: 'tag', op: 'updated', records: [{ id: 't2', name: 'x' }] }))
    c.add(change({ entity: 'tag', op: 'deleted', ids: ['t2'] }))
    fire()
    expect(sent[0].changes).toHaveLength(2)
    const created = sent[0].changes.find((ch) => ch.op === 'created')!
    expect(created.records).toEqual([{ id: 't1', name: 'new' }])
    const deleted = sent[0].changes.find((ch) => ch.op === 'deleted')!
    expect(deleted.ids).toEqual(['t2'])
  })

  it('drops created+deleted pairs entirely (never existed for renderers)', () => {
    const { host, sent, fire } = makeHost()
    const c = new DataCoalescer(host)
    c.add(change({ entity: 'tag', op: 'created', records: [{ id: 't1', name: 'a' }] }))
    c.add(change({ entity: 'tag', op: 'deleted', ids: ['t1'] }))
    fire()
    expect(sent).toHaveLength(0)
  })

  it('hydrates resource ids at flush, once, in final state; drops vanished ids', () => {
    const hydrated: string[] = []
    const { host, sent, fire } = makeHost((_e, id) => {
      hydrated.push(id)
      return id === 'gone' ? null : { id, fresh: true }
    })
    const c = new DataCoalescer(host)
    c.add(change({ entity: 'resource', op: 'updated', ids: ['r1'] }))
    c.add(change({ entity: 'resource', op: 'updated', ids: ['r1'] }))
    c.add(change({ entity: 'resource', op: 'updated', ids: ['gone'] }))
    fire()
    expect(hydrated.filter((id) => id === 'r1')).toHaveLength(1)
    expect(sent[0].changes[0].records).toEqual([{ id: 'r1', fresh: true }])
  })

  it('degrades to ids + bulk beyond the per-change record cap', () => {
    const { host, sent, fire } = makeHost()
    const c = new DataCoalescer(host)
    const ids = Array.from({ length: 150 }, (_, i) => `r${i}`)
    c.add(change({ entity: 'resource', op: 'updated', ids }))
    fire()
    const ch = sent[0].changes[0]
    expect(ch.bulk).toBe(true)
    expect(ch.ids).toHaveLength(150)
    expect(ch.records).toBeUndefined()
  })

  it('flushes early without waiting for the timer when the buffer cap is hit', () => {
    const { host, sent } = makeHost()
    const c = new DataCoalescer(host)
    for (let i = 0; i < MAX_PENDING; i++) {
      c.add(change({ entity: 'watcherEvent', op: 'created', ids: [`e${i}`] }))
    }
    expect(sent).toHaveLength(1)
  })

  it('seq increases monotonically across batches', () => {
    const { host, sent, fire } = makeHost()
    const c = new DataCoalescer(host)
    c.add(change({ entity: 'tag', op: 'created', records: [{ id: 't1', name: 'a' }] }))
    fire()
    c.add(change({ entity: 'tag', op: 'created', records: [{ id: 't2', name: 'b' }] }))
    fire()
    expect(sent.map((b) => b.seq)).toEqual([1, 2])
  })

  it('ids-only signal entities pass through as ids (no records fabricated)', () => {
    const { host, sent, fire } = makeHost()
    const c = new DataCoalescer(host)
    c.add(change({ entity: 'projectTag', op: 'updated', ids: ['frontend', 'backend'] }))
    fire()
    const ch = sent[0].changes[0]
    expect(ch.ids).toEqual(['frontend', 'backend'])
    expect(ch.records).toBeUndefined()
  })
})
