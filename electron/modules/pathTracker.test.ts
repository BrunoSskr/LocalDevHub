import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import path from 'path'

// =============================================================================
// pathTracker — the SECOND chokidar instance (suspend/resume + lifecycle)
// -----------------------------------------------------------------------------
// Step 4 already covered the file watcher's move-detection mechanism (basename
// key + 2000 ms window + file-id recovery / mark-missing). pathTracker carries
// its OWN copy of that mechanism, but its center of gravity is suspend()/resume()
// — the teardown the tutorial-delete path relies on so a bulk asset wipe is NOT
// mistaken for the user losing files. That, plus the handle-release half of the
// 91251fa lineage (Step 4 covered the watcher's removeFolder half), is the
// genuinely pathTracker-specific surface tested here.
//
// SAME HARNESS SHAPE AS STEP 4 (watcher.test.ts):
//   - chokidar mocked: a FakeWatcher records .on() handlers so the test can fire
//     synthetic add/unlink events, with a deferrable close() for the handle-race.
//     NEW vs Step 4: pathTracker reconfigures the LIVE watcher via add()/unwatch()
//     as paths move between dirs, and a closed watcher must stop emitting — see
//     the FakeWatcher comments.
//   - ./fileId mocked: no fsutil subprocess; getFileId is driven per-path and
//     findFileByFileId per-test. (Resolves the same module database.ts imports,
//     so registerPath/movePathFileIdRecord never shell out either.)
//   - real: the DB through initTestDb (the shipping schema + migrations) and
//     dataBus.runWithOrigin. pathTracker sends NO IPC (unlike the watcher), so
//     there is no mainWindow to mock — mutations are asserted straight off the DB.
//
// SCOPE (hard): mechanism only. The tutorial seed/delete/restore ORCHESTRATION
// that *uses* suspend/resume (suspend → rmSync → resume, restore idempotency) is
// a later step; the 4-tier rules, folder-move, and the Step 5 identity functions
// are out of scope.
// =============================================================================

// chokidar mock — a fake watcher recording the .on(event, cb) handlers plus a
// controllable close(). Hoisted so the vi.mock factory can reach it.
const chokidarMock = vi.hoisted(() => {
  class FakeWatcher {
    handlers = new Map<string, Array<(...args: unknown[]) => void>>()
    closeCalls = 0
    closed = false
    // pathTracker reconfigures the live watcher as registered paths move between
    // directories (dirRefCount bookkeeping). The watcher itself owns no add/unwatch
    // in Step 4 (one watcher per folder); here they are observable so a move can be
    // asserted to re-point the watch set.
    addCalls: string[] = []
    unwatchCalls: string[] = []
    // close() resolution is deferrable so the handle-release test can hold the
    // promise open and assert suspend() only settles once chokidar releases.
    deferClose = false
    private closeResolve: (() => void) | null = null

    on(event: string, cb: (...args: unknown[]) => void): this {
      const list = this.handlers.get(event) ?? []
      list.push(cb)
      this.handlers.set(event, list)
      return this
    }

    add(dir: string): void { this.addCalls.push(dir) }
    unwatch(dir: string): void { this.unwatchCalls.push(dir) }

    /** Drive a synthetic fs event into every handler — UNLESS closed. chokidar's
     *  close() "Removes all listeners from watched files" and emits no further
     *  events; modelling that is what makes suspend()'s guard real — once the OS
     *  handle is released the tutorial-delete unlink burst reaches no handler. */
    emit(event: string, ...args: unknown[]): void {
      if (this.closed) return
      for (const cb of this.handlers.get(event) ?? []) cb(...args)
    }

    close(): Promise<void> {
      this.closeCalls++
      const finish = () => { this.closed = true; this.handlers.clear() }
      if (this.deferClose) return new Promise<void>((res) => { this.closeResolve = () => { finish(); res() } })
      finish()
      return Promise.resolve()
    }

    /** Release a deferred close() (handle-race regression). */
    settleClose(): void { this.closeResolve?.() }
  }

  const created: Array<{ path: unknown; options: Record<string, unknown>; watcher: InstanceType<typeof FakeWatcher> }> = []
  return { FakeWatcher, created }
})

vi.mock('chokidar', () => ({
  default: {
    watch: (watchPath: unknown, options: Record<string, unknown>) => {
      const watcher = new chokidarMock.FakeWatcher()
      chokidarMock.created.push({ path: watchPath, options, watcher })
      return watcher
    },
  },
}))

// fileId mock: keep the harness off fsutil. getFileId is driven per-path through
// a Map so registerPath / movePathFileIdRecord resolve deterministically without
// depending on call ordering; findFileByFileId is set per recovery test.
const fileIdMock = vi.hoisted(() => ({
  getFileId: vi.fn((_path: string): string | null => null),
  findFileByFileId: vi.fn((_fileId: string, _drive: string): string | null => null),
}))
vi.mock('./fileId', () => fileIdMock)

import { initTestDb } from '../../test/fixtures/initTestDb'
import { pathTrackerService } from './pathTracker'
import {
  createProject,
  createResource,
  getResourceById,
  registerPath,
  getPathFileIdsByPath,
} from './database'

/** The FakeWatcher most recently handed to chokidar.watch(). */
function latestWatcher() {
  return chokidarMock.created[chokidarMock.created.length - 1].watcher
}

let projectId: string
// path → file-id the mocked getFileId hands back for that path.
const fileIdByPath = new Map<string, string>()

/** Register a path in path_file_ids with a known file-id (drives getFileId). */
function register(resourceId: string, fieldRef: string, filePath: string, fileId: string): void {
  fileIdByPath.set(filePath, fileId)
  registerPath(resourceId, fieldRef, filePath)
}

/** A bare resource whose `content` is a file path (the 'content' field_ref). */
function fileResource(content: string): string {
  return createResource({ projectId, type: 'file', name: path.basename(content), content }).id
}

beforeEach(() => {
  vi.useFakeTimers()
  chokidarMock.created.length = 0
  fileIdByPath.clear()
  fileIdMock.getFileId.mockReset().mockImplementation((p: string) => fileIdByPath.get(p) ?? null)
  fileIdMock.findFileByFileId.mockReset().mockReturnValue(null)
  initTestDb() // fresh in-memory DB through the real schema + migrations
  projectId = createProject({ name: 'P' }).id
})

afterEach(() => {
  pathTrackerService.stop()
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('pathTracker harness sanity', () => {
  it('init() watches the registered dirs (depth 0) and wires unlink/add handlers', () => {
    const A = 'C:\\demo\\asset.png'
    const res = fileResource(A)
    register(res, 'content', A, 'fid-A')

    pathTrackerService.init()

    expect(chokidarMock.created).toHaveLength(1)
    const w = latestWatcher()
    expect(w.handlers.has('unlink')).toBe(true)
    expect(w.handlers.has('add')).toBe(true)
    expect(chokidarMock.created[0].path).toContain('C:\\demo') // parent dir of the path
    expect(chokidarMock.created[0].options).toMatchObject({ depth: 0, ignoreInitial: true, persistent: true })
  })

  it('init() with no registered paths starts no watcher', () => {
    pathTrackerService.init()
    expect(chokidarMock.created).toHaveLength(0)
  })
})

// -----------------------------------------------------------------------------
// suspend()/resume() — the centerpiece.
//
// suspend() is NOT a "suspended" flag the handlers check; it CLOSES the watcher
// (awaited) and nulls it. So "suspended ignores events" means: the event source
// is gone — chokidar, closed, emits nothing, and the in-flight recentUnlinks map
// is cleared. This is precisely the protection the tutorial-delete relies on so a
// bulk asset wipe under suspension is never seen as the user losing files.
// -----------------------------------------------------------------------------
describe('pathTracker suspend/resume', () => {
  const A = 'C:\\demo\\asset.png'

  it('suspended: an unlink burst causes ZERO mutation (the tutorial-wipe guard)', async () => {
    const res = fileResource(A)
    register(res, 'content', A, 'fid-A')
    pathTrackerService.init()
    const w = latestWatcher()

    await pathTrackerService.suspend() // releases the handle; close() detaches listeners
    expect(w.closeCalls).toBe(1)

    // The bulk tutorial-asset deletion that happens while suspended.
    for (let i = 0; i < 5; i++) w.emit('unlink', A)
    vi.advanceTimersByTime(2001) // and let any (there is none) pending timer fire

    // Nothing moved, nothing marked missing, the registration is intact.
    expect(fileIdMock.findFileByFileId).not.toHaveBeenCalled()
    const r = getResourceById(res)!
    expect(r.isMissing).toBe(false)
    expect(r.content).toBe(A)
    expect(getPathFileIdsByPath(A)).toHaveLength(1)
  })

  it('resume() rebuilds the watcher from the registered paths and processes events again', async () => {
    const B = 'C:\\demo\\moved\\asset.png' // same basename, new dir
    const res = fileResource(A)
    register(res, 'content', A, 'fid-A')
    fileIdByPath.set(B, 'fid-A') // B resolves to the same id after the move
    pathTrackerService.init()

    await pathTrackerService.suspend()
    pathTrackerService.resume() // init() again from the still-registered path

    expect(chokidarMock.created).toHaveLength(2) // a fresh watcher, not the closed one
    const w = latestWatcher()
    w.emit('unlink', A)
    w.emit('add', B) // immediate → inside the 2000 ms move window → repoint

    const r = getResourceById(res)!
    expect(r.content).toBe(B)
    expect(r.isMissing).toBe(false)
    expect(getPathFileIdsByPath(A)).toHaveLength(0)
    expect(getPathFileIdsByPath(B)).toHaveLength(1)
  })

  it('events arriving while suspended are DROPPED, not queued for resume', async () => {
    const res = fileResource(A)
    register(res, 'content', A, 'fid-A')
    pathTrackerService.init()
    const w = latestWatcher()

    await pathTrackerService.suspend()
    for (let i = 0; i < 3; i++) w.emit('unlink', A) // dropped: watcher is closed
    pathTrackerService.resume() // a fresh watcher with an empty recentUnlinks map

    // The fresh watcher saw none of the suspended-era events; advancing the clock
    // produces nothing (no queued work carried across the suspend boundary).
    vi.advanceTimersByTime(2001)
    expect(getResourceById(res)!.isMissing).toBe(false)
    expect(getPathFileIdsByPath(A)).toHaveLength(1)
  })

  it('a recovery still pending when suspend() runs is dropped (recentUnlinks cleared)', async () => {
    const res = fileResource(A)
    register(res, 'content', A, 'fid-A')
    pathTrackerService.init()
    const w = latestWatcher()

    w.emit('unlink', A)                 // schedules the 2000 ms recovery/missing timeout
    await pathTrackerService.suspend()  // clears recentUnlinks before the window elapses
    vi.advanceTimersByTime(2001)        // the orphaned timeout fires into a suspended service

    // The timeout found no recentUnlinks entry → no recovery attempt, no missing-mark.
    expect(fileIdMock.findFileByFileId).not.toHaveBeenCalled()
    expect(getResourceById(res)!.isMissing).toBe(false)
    expect(getPathFileIdsByPath(A)).toHaveLength(1)
  })
})

// -----------------------------------------------------------------------------
// Handle-release ordering — the pathTracker half of commit 91251fa.
//
// 91251fa added suspend()/resume() to pathTracker (it had neither before) so the
// tutorial delete can release pathTracker's chokidar handles BEFORE its fs.rmSync
// — parallel to the watcher's removeFolder() returning chokidar's close() promise
// (Step 4 covered that half). On Windows an open ReadDirectoryChangesW handle puts
// a removed directory into "delete pending" limbo that a later restore can't
// escape (EPERM/EIO). So the invariant pathTracker MUST hold: suspend()'s awaitable
// stays pending until close() actually settles, and a re-entrant suspend never
// double-closes.
//
// This is the MECHANISM. The tutorial ORCHESTRATION that uses it (suspend → rmSync
// → resume in deleteTutorialAssets) lives in tutorial.ts and is a later step.
// -----------------------------------------------------------------------------
describe('pathTracker handle-release ordering (91251fa)', () => {
  const A = 'C:\\demo\\asset.png'

  it('suspend() does not settle until chokidar close() releases the handle', async () => {
    vi.useRealTimers() // promise/microtask assertions; no timing window in play
    const res = fileResource(A)
    register(res, 'content', A, 'fid-A')
    pathTrackerService.init()
    const w = latestWatcher()
    w.deferClose = true // hold the OS handle open until we release it

    let settled = false
    const suspension = pathTrackerService.suspend()
    // Awaitable so deleteTutorialAssets can gate its rmSync on handle release.
    expect(typeof suspension.then).toBe('function')
    void suspension.then(() => { settled = true })

    await Promise.resolve()
    await Promise.resolve()
    expect(w.closeCalls).toBe(1) // close() was issued…
    expect(settled).toBe(false)  // …but suspend() is still waiting on the handle

    w.settleClose() // the handle is now released
    await suspension
    expect(settled).toBe(true)
  })

  it('no double-close: a second suspend() while already suspended is a no-op', async () => {
    vi.useRealTimers()
    const res = fileResource(A)
    register(res, 'content', A, 'fid-A')
    pathTrackerService.init()
    const w = latestWatcher()

    await pathTrackerService.suspend()
    expect(w.closeCalls).toBe(1)
    // this.watcher was nulled before the await, so a second suspend finds nothing
    // to close — it resolves without re-issuing close() on the released handle.
    await pathTrackerService.suspend()
    expect(w.closeCalls).toBe(1)
  })
})

// -----------------------------------------------------------------------------
// pathTracker-specific move detection (Task 0 finding).
//
// pathTracker carries its OWN move-detection code, but the *mechanism* (basename
// key + 2000 ms window + file-id recovery / mark-missing) is the same shape Step 4
// already proves on the watcher — re-asserting the window timing here would only
// duplicate. What is genuinely UNIQUE to pathTracker, and absent from Step 4, is
// its DATA MODEL: it operates on path_file_ids registrations + resource path
// FIELDS, so one path can carry N registrations (fan-out), it adjusts the live
// watch set via dirRefCount as paths move, and it keys recentUnlinks by basename
// ALONE (merging record arrays) rather than the watcher's per-(name, project) map.
// Those three facets are the only move-detection worth covering here.
// -----------------------------------------------------------------------------
describe('pathTracker move detection (the pathTracker-distinct slice)', () => {
  it('multi-record fan-out: an unlink+add repoints EVERY registration sharing the path, and re-points the watch set', () => {
    const A = 'C:\\demo\\shared.bin'
    const B = 'C:\\demo\\moved\\shared.bin' // same basename, new dir
    const res1 = fileResource(A)
    const res2 = fileResource(A) // a SECOND resource tracking the same file
    register(res1, 'content', A, 'fid-A')
    register(res2, 'content', A, 'fid-A')
    fileIdByPath.set(B, 'fid-A')
    expect(getPathFileIdsByPath(A)).toHaveLength(2)

    pathTrackerService.init()
    const w = latestWatcher()
    w.emit('unlink', A)
    w.emit('add', B) // within the window → move

    // Both resources followed the file; both path_file_ids rows relocated to B.
    expect(getResourceById(res1)!.content).toBe(B)
    expect(getResourceById(res2)!.content).toBe(B)
    expect(getResourceById(res1)!.isMissing).toBe(false)
    expect(getPathFileIdsByPath(A)).toHaveLength(0)
    expect(getPathFileIdsByPath(B)).toHaveLength(2)

    // dirRefCount bookkeeping: the watch set moved off the old dir onto the new one
    // (the watcher has no per-file dir tracking — this is pathTracker-only).
    expect(w.unwatchCalls).toContain('C:\\demo')
    expect(w.addCalls).toContain('C:\\demo\\moved')
  })

  it('multi-record fan-out: a plain delete marks EVERY registration missing, deletes none', () => {
    const A = 'C:\\demo\\shared.bin'
    const res1 = fileResource(A)
    const res2 = fileResource(A)
    register(res1, 'content', A, 'fid-A')
    register(res2, 'content', A, 'fid-A')
    // findFileByFileId default → null: no recovery, falls through to missing.

    pathTrackerService.init()
    latestWatcher().emit('unlink', A)
    vi.advanceTimersByTime(2001) // window closes with no matching add

    expect(getResourceById(res1)!.isMissing).toBe(true)
    expect(getResourceById(res2)!.isMissing).toBe(true)
    // The rows are preserved — a missing file is recoverable, never hard-deleted.
    expect(getResourceById(res1)!.content).toBe(A)
    expect(getResourceById(res2)!.content).toBe(A)
  })

  it('basename-only keying: two same-name unlinks merge; one matching add repoints both', () => {
    // pathTracker keys recentUnlinks by BASENAME alone (no project/dir dimension)
    // and merges record arrays, so two distinct files that happen to share a name,
    // deleted within the window, both follow a single same-named add. This differs
    // from the watcher's per-(fileName, project) keying; pinned as codebase-wins.
    const A1 = 'C:\\demo\\one\\report.txt'
    const A2 = 'C:\\demo\\two\\report.txt' // different file, SAME basename
    const B = 'C:\\demo\\dest\\report.txt'
    const res1 = fileResource(A1)
    const res2 = fileResource(A2)
    register(res1, 'content', A1, 'fid-1')
    register(res2, 'content', A2, 'fid-2')
    fileIdByPath.set(B, 'fid-B')

    pathTrackerService.init()
    const w = latestWatcher()
    w.emit('unlink', A1)
    w.emit('unlink', A2) // merges under recentUnlinks['report.txt']
    w.emit('add', B)     // one add, same basename → repoints BOTH merged records

    expect(getResourceById(res1)!.content).toBe(B)
    expect(getResourceById(res2)!.content).toBe(B)
    expect(getPathFileIdsByPath(A1)).toHaveLength(0)
    expect(getPathFileIdsByPath(A2)).toHaveLength(0)
    expect(getPathFileIdsByPath(B)).toHaveLength(2)

    // The two pending unlink timeouts are now inert — the add consumed the merged
    // entry, so firing them must not double-process or spuriously mark missing.
    vi.advanceTimersByTime(2001)
    expect(getResourceById(res1)!.content).toBe(B)
    expect(getResourceById(res2)!.isMissing).toBe(false)
  })
})
