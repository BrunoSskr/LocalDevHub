/**
 * dataBroadcaster fan-out + resource hydration — the main-side delivery stage
 * of the change-propagation pipeline. It subscribes to the dataBus, feeds the
 * (already-tested) coalescer, and sends each flushed batch to every window.
 *
 * Verified here:
 *  - data:changed reaches EVERY live window (and destroyed windows are skipped);
 *  - the deliberate asymmetry — `resource` entities are hydrated to full objects
 *    via getResourceById, while non-resource entities stay id-only.
 *
 * `electron` is mocked so BrowserWindow.getAllWindows returns fake windows with
 * a spied webContents.send; the DB is the real schema (initTestDb), so the
 * hydrate path returns genuine resource records. Fake timers drive the 75 ms
 * coalescing flush deterministically.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

type FakeWindow = { isDestroyed: () => boolean; webContents: { send: ReturnType<typeof vi.fn> } }

const h = vi.hoisted(() => ({ windows: [] as FakeWindow[] }))

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => h.windows },
}))

import { initTestDb } from '../../test/fixtures/initTestDb'
import { initDataBroadcaster } from './dataBroadcaster'
import { dataBus } from './dataBus'
import { createProject, createResource } from './database'
import type { DataChange } from '../../src/types/dataEvents'

function fakeWindow(destroyed = false): FakeWindow {
  return { isDestroyed: () => destroyed, webContents: { send: vi.fn() } }
}

function emit(change: Partial<DataChange> & Pick<DataChange, 'entity' | 'op'>): void {
  dataBus.emit('change', { origin: 'ipc', ...change } as DataChange)
}

beforeEach(() => {
  h.windows = []
  dataBus.removeAllListeners('change')
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  dataBus.removeAllListeners('change')
})

describe('dataBroadcaster fan-out', () => {
  it('delivers one data:changed batch to every live window and skips destroyed ones', () => {
    initTestDb()
    const w1 = fakeWindow()
    const w2 = fakeWindow()
    const dead = fakeWindow(true)
    h.windows = [w1, w2, dead]

    initDataBroadcaster()
    emit({ entity: 'tag', op: 'updated', ids: ['t1'] })
    vi.advanceTimersByTime(80) // past the 75 ms flush window

    expect(w1.webContents.send).toHaveBeenCalledTimes(1)
    expect(w1.webContents.send).toHaveBeenCalledWith('data:changed', expect.objectContaining({
      seq: expect.any(Number),
      changes: expect.any(Array),
    }))
    expect(w2.webContents.send).toHaveBeenCalledTimes(1)
    expect(dead.webContents.send).not.toHaveBeenCalled()

    // The very same batch object fans out to each window.
    expect(w1.webContents.send.mock.calls[0][1]).toBe(w2.webContents.send.mock.calls[0][1])
  })
})

describe('dataBroadcaster resource hydration asymmetry', () => {
  it('hydrates resource entities to full records, leaves non-resource entities id-only', () => {
    let resourceId = ''
    initTestDb({
      seed: () => {
        const p = createProject({ name: 'P', description: '', color: '#378ADD', groupName: '' })
        resourceId = createResource({
          projectId: p.id, type: 'unassigned', name: 'Res', description: '', content: '', extra: {},
        }).id
      },
    })
    const w = fakeWindow()
    h.windows = [w]

    initDataBroadcaster()
    // One resource change (by id) alongside two non-resource changes (by id).
    emit({ entity: 'resource', op: 'updated', ids: [resourceId] })
    emit({ entity: 'tag', op: 'updated', ids: ['t1'] })
    emit({ entity: 'project', op: 'updated', ids: ['p1'] })
    vi.advanceTimersByTime(80)

    const batch = w.webContents.send.mock.calls[0][1]
    const resourceChange = batch.changes.find((c: DataChange) => c.entity === 'resource')
    const tagChange = batch.changes.find((c: DataChange) => c.entity === 'tag')
    const projectChange = batch.changes.find((c: DataChange) => c.entity === 'project')

    // resource → hydrated via getResourceById to a FULL object (not just an id).
    expect(resourceChange.records).toHaveLength(1)
    expect(resourceChange.records[0]).toMatchObject({
      id: resourceId, name: 'Res', projectId: expect.any(String),
    })
    expect(resourceChange.ids).toBeUndefined()

    // non-resource → id-only, never hydrated to records (the other side of it).
    expect(tagChange.ids).toEqual(['t1'])
    expect(tagChange.records).toBeUndefined()
    expect(projectChange.ids).toEqual(['p1'])
    expect(projectChange.records).toBeUndefined()
  })
})
