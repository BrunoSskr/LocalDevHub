// @vitest-environment jsdom
//
// Renderer-side batch routing — the last stage of the change-propagation
// pipeline. Synthetic DataChangedBatch objects are fed into the router (which
// is reached through the onDataChanged subscription initDataEvents installs,
// since handleBatch itself is module-private) to assert:
//
//  - entity-handler routing: a change reaches handlers for its own entity only;
//  - useInvalidation: subscribers fire for affected entities (direct ∪ cascade)
//    and not for unrelated ones, and unmount unsubscribes;
//  - seq-discontinuity → FULL rehydrate: a gap in `seq` takes the rehydrate
//    path instead of applying the batch incrementally (the safeguard that keeps
//    a dropped/out-of-order batch from leaving the UI permanently stale).
//
// CASCADE_EXPANSION correctness itself is drift-guarded by cascadeMap.test.ts;
// here it is only relied upon, not re-asserted.
//
// The router's module state (lastSeq, registries) is process-global with no
// reset hook, so each test reads currentSeq() for its baseline, keeps seq
// continuous except where a gap is under test, and asserts only on its own
// fresh spies.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import {
  initDataEvents,
  registerEntityHandler,
  registerInvalidation,
  registerRehydrate,
  useInvalidation,
  currentSeq,
} from './dataEvents'
import type { DataChange, DataChangedBatch, EntityType } from '../types/dataEvents'

let feed: (batch: DataChangedBatch) => void

beforeAll(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  ;(window as unknown as Record<string, unknown>).electronAPI = {
    onDataChanged: (cb: (b: DataChangedBatch) => void) => {
      feed = cb
      return () => {}
    },
  }
  initDataEvents()
})

function batch(
  seq: number,
  changes: Array<Partial<DataChange> & Pick<DataChange, 'entity' | 'op'>>,
): DataChangedBatch {
  return { seq, ts: 0, changes: changes.map((c) => ({ origin: 'ipc', ...c })) as DataChange[] }
}

// Next continuous seq from the live module counter — keeps tests order-independent.
const nextSeq = () => currentSeq() + 1

let roots: Array<{ root: Root }> = []
function render(el: React.ReactElement) {
  const container = document.createElement('div')
  const root = createRoot(container)
  act(() => root.render(el))
  const entry = { root }
  roots.push(entry)
  return {
    unmount: () => {
      act(() => root.unmount())
      roots = roots.filter((e) => e !== entry)
    },
  }
}

afterEach(() => {
  roots.forEach(({ root }) => act(() => root.unmount()))
  roots = []
})

describe('renderer batch routing', () => {
  it('routes a change to the entity handlers for its entity, not others', () => {
    const tagHandler = vi.fn()
    const projectHandler = vi.fn()
    registerEntityHandler('tag', tagHandler)
    registerEntityHandler('project', projectHandler)

    act(() => feed(batch(nextSeq(), [{ entity: 'tag', op: 'updated', records: [{ id: 't1' }] }])))

    expect(tagHandler).toHaveBeenCalledTimes(1)
    expect(projectHandler).not.toHaveBeenCalled()
  })

  it('useInvalidation fires for affected entities, ignores unrelated ones, and stops after unmount', () => {
    const refetch = vi.fn()
    function Probe({ entities }: { entities: EntityType[] }) {
      useInvalidation(entities, refetch)
      return null
    }
    const { unmount } = render(React.createElement(Probe, { entities: ['watchFolder'] }))

    // Direct hit.
    act(() => feed(batch(nextSeq(), [{ entity: 'watchFolder', op: 'updated', ids: ['w1'] }])))
    expect(refetch).toHaveBeenCalledTimes(1)

    // Unrelated change: tag expands to {tag, resource}; watchFolder is untouched.
    act(() => feed(batch(nextSeq(), [{ entity: 'tag', op: 'updated', ids: ['x'] }])))
    expect(refetch).toHaveBeenCalledTimes(1)

    // Unsubscribe on unmount → no further delivery.
    unmount()
    act(() => feed(batch(nextSeq(), [{ entity: 'watchFolder', op: 'updated', ids: ['w2'] }])))
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('invalidation matches through cascade expansion (a resource change affects a tag listener)', () => {
    const refetch = vi.fn()
    // resource cascades to tag (resource_tags counts / tags-in-use) per CASCADE_EXPANSION.
    const unsub = registerInvalidation(['tag'], refetch)

    act(() => feed(batch(nextSeq(), [{ entity: 'resource', op: 'updated', ids: ['r1'] }])))
    expect(refetch).toHaveBeenCalledTimes(1)

    unsub()
  })

  it('a gap in seq triggers a full rehydrate instead of applying the batch incrementally', () => {
    const rehydrator = vi.fn()
    const entityHandler = vi.fn()
    const invalidate = vi.fn()
    registerRehydrate(rehydrator)
    registerEntityHandler('resourceType', entityHandler)
    const unsub = registerInvalidation(['resourceType'], invalidate)

    const base = currentSeq()

    // Continuous baseline batch → applied incrementally.
    act(() => feed(batch(base + 1, [{ entity: 'resourceType', op: 'updated', ids: ['rt1'] }])))
    expect(entityHandler).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(rehydrator).not.toHaveBeenCalled()

    // GAP: skip base+2, jump to base+3 → the router must rehydrate, not apply.
    act(() => feed(batch(base + 3, [{ entity: 'resourceType', op: 'updated', ids: ['rt2'] }])))
    expect(rehydrator).toHaveBeenCalledTimes(1) // full rehydrate ran
    expect(entityHandler).toHaveBeenCalledTimes(1) // gapped batch NOT applied incrementally
    expect(invalidate).toHaveBeenCalledTimes(2) // rehydrateAll refetches all invalidations once

    unsub()
  })
})
