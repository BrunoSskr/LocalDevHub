/**
 * dataBus emission semantics — the main-side entry of the change-propagation
 * pipeline (dataBus → coalescer → broadcaster → renderer). The coalescer is
 * already covered by dataCoalescer.test.ts; this guards what feeds it:
 *
 *  - emission is POST-COMMIT only (a mutation's internal db.transaction is
 *    aggregated into the post-commit signals, never one event per write), and
 *    a rolled-back transaction emits NOTHING (the emit line is past the throw);
 *  - runWithOrigin stamps the active origin (default 'ipc'); and
 *  - suppressDataEvents suppresses the whole block — the exact mechanism the
 *    import-hardening path relies on (importAllData runs importAllDataInner
 *    inside suppressDataEvents and reloads windows instead of emitting).
 *
 * Runs against the REAL schema via initTestDb; the database module's exported
 * mutators emit on the real dataBus, which we observe with a listener.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { dataBus, runWithOrigin, suppressDataEvents } from './dataBus'
import { initTestDb } from '../../test/fixtures/initTestDb'
import {
  createProject,
  createResource,
  setResourceTags,
  setProjectTags,
  getProjectById,
  exportAllData,
  importAllData,
} from './database'
import type { DataChange } from '../../src/types/dataEvents'

function collect(): DataChange[] {
  const events: DataChange[] = []
  dataBus.on('change', (c: DataChange) => events.push(c))
  return events
}

const project = (name: string) => ({ name, description: '', color: '#378ADD', groupName: '' })

afterEach(() => {
  dataBus.removeAllListeners('change')
})

describe('dataBus post-commit emission', () => {
  it('emits a single post-commit event carrying the committed record', () => {
    initTestDb()
    const events = collect()

    const created = createProject(project('P'))

    const projectEvents = events.filter((e) => e.entity === 'project')
    expect(projectEvents).toHaveLength(1)
    expect(projectEvents[0].op).toBe('created')
    // The emitted record is the committed row — readable through the module's
    // own read path, i.e. the write was committed before the emit fired.
    const rec = projectEvents[0].records?.[0] as { id: string }
    expect(rec.id).toBe(created.id)
    expect(getProjectById(created.id)).not.toBeNull()
  })

  it('aggregates an internal transaction into post-commit signals (not one event per write)', () => {
    initTestDb()
    const p = createProject(project('P'))
    const r = createResource({
      projectId: p.id, type: 'unassigned', name: 'R', description: '', content: '', extra: {},
    })
    const events = collect()

    // setResourceTags does 1 DELETE + 3 tag upserts + 3 association inserts
    // inside ONE db.transaction(); a mid-transaction emit would surface many
    // events. The contract is exactly two post-commit signals.
    setResourceTags(r.id, ['alpha', 'beta', 'gamma'])

    expect(events).toHaveLength(2)
    const tagCreated = events.find((e) => e.entity === 'tag' && e.op === 'created')!
    expect(tagCreated.records).toHaveLength(3)
    const resUpdated = events.find((e) => e.entity === 'resource' && e.op === 'updated')!
    expect(resUpdated.ids).toEqual([r.id])
  })

  it('emits nothing when an explicit transaction rolls back', () => {
    initTestDb()
    const events = collect()

    // setProjectTags wraps DELETE+INSERT in db.transaction(); inserting a
    // project_tags row for a non-existent project FK-violates → the whole
    // transaction rolls back and the post-commit emit lines never run.
    expect(() => setProjectTags('no-such-project', ['x'])).toThrow()
    expect(events).toHaveLength(0)
  })
})

describe('dataBus origin tagging', () => {
  it('runWithOrigin stamps the active origin and restores the previous one', () => {
    initTestDb()
    const events = collect()

    createProject(project('A'))
    expect(events.at(-1)?.origin).toBe('ipc') // default

    runWithOrigin('watcher', () => createProject(project('B')))
    expect(events.at(-1)?.origin).toBe('watcher')

    createProject(project('C'))
    expect(events.at(-1)?.origin).toBe('ipc') // restored after the block
  })
})

describe('dataBus suppression (import path mechanism)', () => {
  it('suppressDataEvents suppresses a mutation, then restores emission', () => {
    initTestDb()
    const events = collect()

    suppressDataEvents(() => createProject(project('X')))
    expect(events).toHaveLength(0)

    createProject(project('Y'))
    expect(events).toHaveLength(1) // restored after the block
  })

  it('importAllData emits nothing — its writes run inside suppressDataEvents', () => {
    // Build a real backup from seeded data.
    initTestDb()
    const p = createProject(project('P'))
    createResource({
      projectId: p.id, type: 'unassigned', name: 'R', description: '', content: '', extra: {},
    })
    const backup = exportAllData()

    // Fresh DB: subscribe, then import. importAllData clears + re-inserts every
    // table (many writes) but emits nothing — windows reload instead. This is
    // the suppression the import-hardening fix depends on.
    initTestDb()
    const events = collect()
    importAllData(backup)
    expect(events).toHaveLength(0)
  })
})
