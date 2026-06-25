import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// =============================================================================
// Deterministic watcher harness
// -----------------------------------------------------------------------------
// The file watcher is the app's highest-risk subsystem (timing-hazardous,
// recently churned — see the 91251fa handle-race) and chokidar's real fs-event
// timing resists clean automation. So we drive the watcher's *correctness*
// deterministically: mock chokidar (capture the .on() handlers and emit
// synthetic add/change/unlink events on demand) and use vi.useFakeTimers() to
// step across the 2000 ms move-detection window with no real waits — the same
// manual-clock discipline that makes dataCoalescer.test.ts flake-free.
//
// What is real here: the database (booted through the REAL schema + migrations
// via initTestDb, so getResourceByPath/createResource/insertWatcherEvent all run
// the shipping code) and dataBus.runWithOrigin. What is mocked: chokidar (the
// fs-event source), ./fileId (no fsutil subprocess; controlled move-recovery),
// and ./mainWindow (capture the IPC sends to the renderer).
//
// fileId real parsing / path_file_ids / pathTracker / the 4-tier type+tag rules
// / folder-move restart are LATER steps — out of scope here.
// =============================================================================

// chokidar mock: a fake watcher that records the registered .on(event, cb)
// handlers so the test can fire synthetic fs events, plus a controllable close()
// for the handle-race regression. Hoisted so the vi.mock factory can reach it.
const chokidarMock = vi.hoisted(() => {
  class FakeWatcher {
    handlers = new Map<string, Array<(...args: unknown[]) => void>>()
    closeCalls = 0
    // close() resolution is deferrable so a test can hold the promise open and
    // assert that removeFolder() only settles once chokidar releases the handle.
    deferClose = false
    private closeResolve: (() => void) | null = null

    on(event: string, cb: (...args: unknown[]) => void): this {
      const list = this.handlers.get(event) ?? []
      list.push(cb)
      this.handlers.set(event, list)
      return this
    }

    /** Drive a synthetic fs event into every handler the watcher registered. */
    emit(event: string, ...args: unknown[]): void {
      for (const cb of this.handlers.get(event) ?? []) cb(...args)
    }

    close(): Promise<void> {
      this.closeCalls++
      if (this.deferClose) return new Promise<void>((res) => { this.closeResolve = res })
      return Promise.resolve()
    }

    /** Release a deferred close() (handle-race regression). */
    settleClose(): void { this.closeResolve?.() }
  }

  const created: Array<{ path: string; options: Record<string, unknown>; watcher: InstanceType<typeof FakeWatcher> }> = []
  return { FakeWatcher, created }
})

vi.mock('chokidar', () => ({
  default: {
    watch: (watchPath: string, options: Record<string, unknown>) => {
      const watcher = new chokidarMock.FakeWatcher()
      chokidarMock.created.push({ path: watchPath, options, watcher })
      return watcher
    },
  },
}))

// fileId mock: keep the harness off `fsutil` (no subprocess) and let move tests
// drive findFileByFileId with controlled results. This also covers database.ts's
// own getFileId import (same resolved module), so seeding never shells out.
const fileIdMock = vi.hoisted(() => ({
  getFileId: vi.fn((_path: string): string | null => null),
  findFileByFileId: vi.fn((_fileId: string, _drive: string): string | null => null),
}))
vi.mock('./fileId', () => fileIdMock)

// mainWindow mock: capture the IPC sends so we can assert the watcher told the
// renderer the right thing (fileMoved vs fileMissing vs fileAdded).
const ipcMock = vi.hoisted(() => {
  const send = vi.fn()
  return { send, getMainWindow: vi.fn(() => ({ webContents: { send } })) }
})
vi.mock('./mainWindow', () => ({
  getMainWindow: ipcMock.getMainWindow,
  setMainWindow: vi.fn(),
}))

import { initTestDb } from '../../test/fixtures/initTestDb'
import { watcherService } from './watcher'
import {
  createProject,
  createWatchFolder,
  assignFolderToProject,
  createResource,
  setResourceFileId,
  getResourceById,
  getResourcesByProject,
  getWatcherEvents,
} from './database'

/** The FakeWatcher most recently handed to startFolder(). */
function latestWatcher() {
  return chokidarMock.created[chokidarMock.created.length - 1].watcher
}

/** Seed project + watch folder + enabled assignment, then boot the watcher. */
function setupWatched(opts: { defaultTags?: string[] } = {}) {
  const project = createProject({ name: 'Project' })
  const folder = createWatchFolder({
    path: 'C:\\watched',
    label: 'Inbox',
    extensions: [],
    blacklist: [],
    depth: 99,
  })
  assignFolderToProject(folder.id, project.id, opts.defaultTags ?? [])
  watcherService.start()
  return { project, folder, watcher: latestWatcher() }
}

const eventsOfType = (type: string) => getWatcherEvents().filter((e) => e.eventType === type)

beforeEach(() => {
  vi.useFakeTimers()
  chokidarMock.created.length = 0
  fileIdMock.getFileId.mockReturnValue(null)
  fileIdMock.findFileByFileId.mockReturnValue(null)
  ipcMock.send.mockClear()
  initTestDb() // fresh in-memory DB through the real schema + migrations
})

afterEach(() => {
  watcherService.stop()
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('watcher harness sanity', () => {
  it('mocks chokidar and registers add/unlink handlers on start', () => {
    const { folder, watcher } = setupWatched()
    expect(chokidarMock.created).toHaveLength(1)
    expect(chokidarMock.created[0].path).toBe(folder.path)
    expect(watcher.handlers.has('add')).toBe(true)
    expect(watcher.handlers.has('unlink')).toBe(true)
  })
})

describe('watcher move detection (2000 ms window)', () => {
  const A = 'C:\\watched\\old\\report.txt'
  const B = 'C:\\watched\\new\\report.txt' // same basename, different path

  it('move: unlink(A) then add(B) within 2000 ms repoints the resource, no delete, no new resource', () => {
    const { project, watcher } = setupWatched()
    const res = createResource({ projectId: project.id, type: 'unassigned', name: 'report.txt', content: A, addedViaWatcher: true })

    watcher.emit('unlink', A)
    watcher.emit('add', B) // immediate → inside the window

    const after = getResourceById(res.id)!
    expect(after.content).toBe(B)          // path updated A → B
    expect(after.isMissing).toBe(false)    // not marked missing
    expect(getResourcesByProject(project.id)).toHaveLength(1) // no new resource

    expect(eventsOfType('moved')).toHaveLength(1)
    expect(eventsOfType('missing')).toHaveLength(0)
    expect(eventsOfType('added')).toHaveLength(0)
    expect(ipcMock.send).toHaveBeenCalledWith('watcher:fileMoved', expect.objectContaining({ resourceId: res.id, newPath: B }))
    expect(ipcMock.send).not.toHaveBeenCalledWith('watcher:fileMissing', expect.anything())

    // The unlink's pending 2000 ms timeout must now be inert — the add already
    // consumed the recentUnlinks entry, so firing it must NOT mark the file missing.
    vi.advanceTimersByTime(2001)
    expect(getResourceById(res.id)!.isMissing).toBe(false)
    expect(eventsOfType('missing')).toHaveLength(0)
  })

  it('delete+create: unlink(A) then add(B) AFTER 2000 ms are two independent operations', () => {
    const { project, watcher } = setupWatched()
    const res = createResource({ projectId: project.id, type: 'unassigned', name: 'report.txt', content: A, addedViaWatcher: true })

    watcher.emit('unlink', A)
    vi.advanceTimersByTime(2001) // window closes → unlink resolves to a delete
    watcher.emit('add', B)       // arrives too late to be a move → a fresh create

    // Original resource: marked missing (the watcher's "delete" = mark missing,
    // never a hard row delete). New resource: created at B.
    expect(getResourceById(res.id)!.isMissing).toBe(true)
    const all = getResourcesByProject(project.id)
    expect(all).toHaveLength(2)
    const created = all.find((r) => r.content === B)!
    expect(created).toBeDefined()
    expect(created.id).not.toBe(res.id)

    expect(eventsOfType('missing')).toHaveLength(1)
    expect(eventsOfType('added')).toHaveLength(1)
    expect(eventsOfType('moved')).toHaveLength(0)
    expect(ipcMock.send).toHaveBeenCalledWith('watcher:fileMissing', expect.objectContaining({ resourceId: res.id }))
    expect(ipcMock.send).toHaveBeenCalledWith('watcher:fileAdded', expect.objectContaining({ filePath: B }))
  })

  it('plain delete: unlink(A) with no matching add marks the resource missing', () => {
    const { project, watcher } = setupWatched()
    const res = createResource({ projectId: project.id, type: 'unassigned', name: 'report.txt', content: A, addedViaWatcher: true })

    watcher.emit('unlink', A)
    expect(getResourceById(res.id)!.isMissing).toBe(false) // nothing fires before the window
    vi.advanceTimersByTime(2001)

    expect(getResourceById(res.id)!.isMissing).toBe(true)
    expect(getResourcesByProject(project.id)).toHaveLength(1)
    expect(eventsOfType('missing')).toHaveLength(1)
    expect(eventsOfType('moved')).toHaveLength(0)
    expect(eventsOfType('added')).toHaveLength(0)
    expect(ipcMock.send).toHaveBeenCalledWith('watcher:fileMissing', expect.objectContaining({ resourceId: res.id }))
  })

  it('file-id recovery: a missing-window unlink relocated by file-id becomes a move, not a miss', () => {
    const { project, watcher } = setupWatched()
    const res = createResource({ projectId: project.id, type: 'unassigned', name: 'report.txt', content: A, addedViaWatcher: true })
    setResourceFileId(res.id, 'abc123') // resource now carries an NTFS file-id
    const recovered = 'C:\\watched\\moved\\report.txt'
    fileIdMock.findFileByFileId.mockReturnValue(recovered)

    watcher.emit('unlink', A)
    vi.advanceTimersByTime(2001) // no add: the timeout falls back to file-id recovery

    expect(fileIdMock.findFileByFileId).toHaveBeenCalledWith('abc123', 'C') // drive from the path
    const after = getResourceById(res.id)!
    expect(after.content).toBe(recovered) // repointed, not lost
    expect(after.isMissing).toBe(false)
    expect(eventsOfType('moved')).toHaveLength(1)
    expect(eventsOfType('missing')).toHaveLength(0)
    expect(ipcMock.send).toHaveBeenCalledWith('watcher:fileMoved', expect.objectContaining({ resourceId: res.id, newPath: recovered }))
  })
})

// -----------------------------------------------------------------------------
// Write-finish debounce.
//
// CODEBASE-WINS NOTE (reported per the brief's "report the discrepancy" rule):
// the 500 ms write-finish debounce is NOT a watcher-owned timer the harness can
// step with vi.advanceTimersByTime(). It lives entirely inside chokidar — the
// watcher delegates it via `awaitWriteFinish: { stabilityThreshold: 500 }` and
// registers NO 'change' handler at all (only add/unlink/unlinkDir). chokidar
// swallows the write burst and emits a single stabilized `add`. So with chokidar
// mocked, there is no in-watcher 500 ms clock to advance; the deterministic,
// watcher-owned facts are (1) it asks chokidar for the 500 ms debounce, (2) a
// 'change' burst is inert (it never reacts per write), and (3) one `add` yields
// exactly one resource. The actual burst→single-`add` coalescing is chokidar's
// own behaviour and is exercised end-to-end in the real-fs smoke (watcher.realfs).
// -----------------------------------------------------------------------------
describe('watcher write-finish debounce', () => {
  it('hands chokidar the 500 ms awaitWriteFinish debounce (the coalescing contract)', () => {
    setupWatched()
    const options = chokidarMock.created[0].options
    expect(options.awaitWriteFinish).toEqual({ stabilityThreshold: 500, pollInterval: 100 })
    expect(options.ignoreInitial).toBe(true)
  })

  it('does not handle per-write change events — a change burst is inert', () => {
    const { project, watcher } = setupWatched()
    // The watcher registers no 'change' listener: write-finish coalescing is fully
    // delegated to chokidar, so a flurry of change events drives zero work.
    expect(watcher.handlers.has('change')).toBe(false)

    const file = 'C:\\watched\\draft.txt'
    for (let i = 0; i < 10; i++) watcher.emit('change', file)
    vi.advanceTimersByTime(1000)

    expect(getResourcesByProject(project.id)).toHaveLength(0)
    expect(getWatcherEvents()).toHaveLength(0)
  })

  it('coalesces to one resource per stabilized add (one add → exactly one created)', () => {
    const { project, watcher } = setupWatched({ defaultTags: ['inbox'] })
    const file = 'C:\\watched\\new-note.txt'

    // chokidar emits a single `add` once the write has stabilized; the watcher
    // turns that into exactly one resource + one 'added' event, never one-per-write.
    watcher.emit('add', file)

    const resources = getResourcesByProject(project.id)
    expect(resources).toHaveLength(1)
    expect(resources[0].content).toBe(file)
    expect(resources[0].tags.map((t) => t.name)).toEqual(['inbox'])
    expect(eventsOfType('added')).toHaveLength(1)
  })
})

// -----------------------------------------------------------------------------
// Handle-race regression — commit 91251fa.
//
// THE RACE: deleting + restoring the tutorial could fail on Windows with EPERM/EIO
// plus an unhandled rejection. Root cause: chokidar watch handles were still open
// on the demo tree when it was removed/recopied. On Windows an open
// ReadDirectoryChangesW handle puts a deleted directory into "delete pending" limbo,
// so a later recreate can't escape. The pre-fix WatcherService.removeFolder() closed
// fire-and-forget and returned `void`:
//     existing.close().catch(() => {}); this.watchers.delete(folderId)   // returns void
// so a caller's `await watcherService.removeFolder(id)` awaited `undefined` and
// resolved IMMEDIATELY — it proceeded to fs.rmSync while the handle was still
// releasing. The fix made removeFolder RETURN chokidar's close() promise so callers
// can actually await handle release before touching the folder on disk.
//
// This reproduces the watcher-core invariant the fix restored deterministically:
// removeFolder's promise must not settle until close() settles. (The tutorial
// orchestration + pathTracker.suspend()/resume() halves of 91251fa are later steps.)
// -----------------------------------------------------------------------------
describe('watcher handle-race regression (91251fa)', () => {
  it('removeFolder awaits chokidar close() — settles only after the handle releases', async () => {
    vi.useRealTimers() // promise/microtask assertions; no timing window in play here
    const { folder, watcher } = setupWatched()
    watcher.deferClose = true // hold the OS handle open until we say so

    let settled = false
    const removal = watcherService.removeFolder(folder.id)
    // Pre-fix this returned `void`; awaiting it resolved instantly. The fix returns
    // chokidar's close() promise, so it must be a thenable still pending on close().
    expect(typeof (removal as Promise<void>)?.then).toBe('function')
    void removal.then(() => { settled = true })

    await Promise.resolve()
    await Promise.resolve()
    expect(watcher.closeCalls).toBe(1) // close() was issued…
    expect(settled).toBe(false)        // …but removeFolder is still waiting on it

    watcher.settleClose() // the handle is now released
    await removal
    expect(settled).toBe(true)

    // The handle is gone from the registry: a second removeFolder is an instantly
    // resolved no-op (no double-close), proving the map entry was cleared.
    await expect(watcherService.removeFolder(folder.id)).resolves.toBeUndefined()
    expect(watcher.closeCalls).toBe(1)
  })

  it('removeFolder on an unknown folder resolves (callers can always await release)', async () => {
    vi.useRealTimers()
    setupWatched()
    await expect(watcherService.removeFolder('does-not-exist')).resolves.toBeUndefined()
  })
})
