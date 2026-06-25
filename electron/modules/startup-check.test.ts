import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'fs'

// =============================================================================
// Startup checks — backfillFileIds + checkMissingFiles (startup-check.ts)
// -----------------------------------------------------------------------------
// These two boot-time routines mutate the user's real resources before the UI
// loads, so the orchestration is pinned here against the REAL schema via
// initTestDb (no inlined DDL). The OS/fs boundary is the only thing mocked:
//
//   ./fileId  → getFileId / findFileByFileId (Step 5 tested these at their real
//               fsutil boundary; here they are controlled inputs so the DB
//               mutations the orchestration drives can be asserted exactly).
//   fs.existsSync → spied, so the test decides which paths are "on disk".
//
// Boot order (codebase wins, electron/main.ts:241-242):
//   checkMissingFiles()                 ← runs FIRST, synchronously
//   setImmediate(() => backfillFileIds()) ← runs AFTER, deferred a tick
// So checkMissingFiles' file-id recovery can only fire for ids that were
// populated at createResource time or by a PRIOR session's backfill — the
// current session's backfill has not run yet when the check executes. See the
// summary for the implication.
// =============================================================================

const fileIdMock = vi.hoisted(() => ({
  getFileId: vi.fn((_path: string): string | null => null),
  findFileByFileId: vi.fn((_fileId: string, _drive: string): string | null => null),
}))
vi.mock('./fileId', () => fileIdMock)

import { initTestDb } from '../../test/fixtures/initTestDb'
import {
  createProject,
  createResource,
  getResourceById,
  setResourceFileId,
  getFileResourcesForBackfill,
  getPathFileIdsByPath,
  registerPath,
} from './database'
import { backfillFileIds, checkMissingFiles } from './startup-check'

/**
 * Seed a file-type resource (the only built-in whose open field is a `path`, so
 * the only type getFileResourcesForBackfill / getFileResourcesNotMissing select).
 * createResource calls getFileId(content) exactly once; the `creationFileId`
 * arg controls what that one call returns, i.e. the file_id the row is born with
 * ('' when null — the "needs backfill" state).
 */
function seedFileResource(
  projectId: string,
  content: string,
  creationFileId: string | null = null,
): string {
  fileIdMock.getFileId.mockReturnValueOnce(creationFileId)
  return createResource({ projectId, type: 'file', name: content, content }).id
}

describe('backfillFileIds — population + gating', () => {
  let projectId: string

  beforeEach(() => {
    fileIdMock.getFileId.mockReset().mockReturnValue(null)
    fileIdMock.findFileByFileId.mockReset().mockReturnValue(null)
    initTestDb()
    projectId = createProject({ name: 'P' }).id
  })

  it('populates file_id for a file resource that lacks one (from getFileId)', () => {
    const id = seedFileResource(projectId, 'C:\\Posao\\needs-id.txt') // born with file_id=''
    expect(getResourceById(id)!.fileId).toBe('')

    fileIdMock.getFileId.mockReturnValue('resolved-id')
    backfillFileIds()

    expect(getResourceById(id)!.fileId).toBe('resolved-id')
  })

  it('leaves an already-populated file_id untouched (no clobbering)', () => {
    const id = seedFileResource(projectId, 'C:\\Posao\\has-id.txt')
    setResourceFileId(id, 'original-id')

    // getFileId would hand back a *different* id if it were consulted for this
    // row — proving the backfill loop never re-resolves an already-populated row.
    fileIdMock.getFileId.mockReturnValue('different-id')
    backfillFileIds()

    expect(getResourceById(id)!.fileId).toBe('original-id')
  })

  it('keeps file_id empty (no garbage) when getFileId cannot resolve the path', () => {
    const id = seedFileResource(projectId, 'C:\\Posao\\unresolvable.txt')

    fileIdMock.getFileId.mockReturnValue(null) // explicit: id never resolves
    expect(() => backfillFileIds()).not.toThrow()

    expect(getResourceById(id)!.fileId).toBe('')
  })

  it('gating: only rows with an empty file_id are in the backfill work-list', () => {
    // The gate is getFileResourcesForBackfill()'s `file_id = ''` filter; a
    // populated row is excluded outright, so the loop never re-shells for it.
    const needs = seedFileResource(projectId, 'C:\\Posao\\empty.txt')
    const populated = seedFileResource(projectId, 'C:\\Posao\\full.txt')
    setResourceFileId(populated, 'already-here')

    const workList = getFileResourcesForBackfill().map((r) => r.id)
    expect(workList).toContain(needs)
    expect(workList).not.toContain(populated)
  })

  it('processes a mixed batch: fills the empty rows, leaves the populated one alone', () => {
    const a = seedFileResource(projectId, 'C:\\Posao\\a.txt')
    const b = seedFileResource(projectId, 'C:\\Posao\\b.txt')
    const c = seedFileResource(projectId, 'C:\\Posao\\c.txt')
    setResourceFileId(c, 'c-keep')

    fileIdMock.getFileId.mockImplementation((p: string) => {
      if (p === 'C:\\Posao\\a.txt') return 'a-id'
      if (p === 'C:\\Posao\\b.txt') return 'b-id'
      return null
    })
    backfillFileIds()

    expect(getResourceById(a)!.fileId).toBe('a-id')
    expect(getResourceById(b)!.fileId).toBe('b-id')
    expect(getResourceById(c)!.fileId).toBe('c-keep') // untouched
  })

  it('also registers resolvable stored paths in path_file_ids (idempotent second pass)', () => {
    // backfill's second pass walks getAllStoredPaths() → registerPath(); assert
    // the orchestration wires it (registerPath internals are Step 5's concern).
    const id = seedFileResource(projectId, 'C:\\Posao\\tracked.txt')

    fileIdMock.getFileId.mockReturnValue('tracked-id')
    backfillFileIds()

    const rows = getPathFileIdsByPath('C:\\Posao\\tracked.txt')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ resourceId: id, fieldRef: 'content', fileId: 'tracked-id' })
  })
})

describe('checkMissingFiles — marks missing + recovers', () => {
  let projectId: string
  // fs.existsSync is the "is this path on disk?" oracle the routine branches on.
  // Spied (not whole-module mocked) so createResource's statSync/initTestDb's
  // unlink keep working; only existsSync is under our control. `present` is the
  // set of paths the test declares to exist for a given run.
  let present: Set<string>

  beforeEach(() => {
    fileIdMock.getFileId.mockReset().mockReturnValue(null)
    fileIdMock.findFileByFileId.mockReset().mockReturnValue(null)
    present = new Set<string>()
    vi.spyOn(fs, 'existsSync').mockImplementation((p) => present.has(p as string))
    initTestDb()
    projectId = createProject({ name: 'P' }).id
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('present: path still on disk → resource untouched, no recovery attempted', () => {
    const id = seedFileResource(projectId, 'C:\\Posao\\here.txt', 'fid-here')
    present.add('C:\\Posao\\here.txt')

    checkMissingFiles()

    const r = getResourceById(id)!
    expect(r.isMissing).toBe(false)
    expect(r.content).toBe('C:\\Posao\\here.txt')
    expect(fileIdMock.findFileByFileId).not.toHaveBeenCalled()
  })

  it('recovered: path gone but findFileByFileId resolves the id → resource repointed', () => {
    const id = seedFileResource(projectId, 'C:\\Posao\\old.txt', 'fid-rec')
    // Pre-register the old path so we can prove the path_file_ids mapping relocates.
    fileIdMock.getFileId.mockReturnValueOnce('fid-rec')
    registerPath(id, 'content', 'C:\\Posao\\old.txt')

    present.add('C:\\Posao\\new.txt') // old.txt is absent; new.txt exists
    fileIdMock.findFileByFileId.mockReturnValue('C:\\Posao\\new.txt')

    checkMissingFiles()

    // drive is derived from the stored path's first char (content.charAt(0)).
    expect(fileIdMock.findFileByFileId).toHaveBeenCalledWith('fid-rec', 'C')
    const r = getResourceById(id)!
    expect(r.content).toBe('C:\\Posao\\new.txt')
    expect(r.isMissing).toBe(false)
    // path_file_ids mapping followed the resource to the new location.
    expect(getPathFileIdsByPath('C:\\Posao\\old.txt')).toHaveLength(0)
    expect(getPathFileIdsByPath('C:\\Posao\\new.txt')).toHaveLength(1)
  })

  it('missing: path gone and no resolution → marked missing, NOT repointed, NOT deleted', () => {
    const id = seedFileResource(projectId, 'C:\\Posao\\gone.txt', 'fid-gone')
    // present stays empty; findFileByFileId default → null.

    checkMissingFiles()

    const r = getResourceById(id)
    expect(r).not.toBeNull() // a missing file is a recoverable record — never vanishes
    expect(r!.isMissing).toBe(true)
    expect(r!.content).toBe('C:\\Posao\\gone.txt') // path preserved, not repointed
  })

  it('missing with no stored file_id → recovery skipped entirely, marked missing', () => {
    const id = seedFileResource(projectId, 'C:\\Posao\\noid.txt', null) // file_id=''
    expect(getResourceById(id)!.fileId).toBe('')

    checkMissingFiles()

    expect(fileIdMock.findFileByFileId).not.toHaveBeenCalled() // gated by `if (fileId)`
    expect(getResourceById(id)!.isMissing).toBe(true)
  })

  it('recovery candidate that is itself absent → falls through to missing', () => {
    // findFileByFileId returns a path, but that path does not exist on disk, so
    // the `&& fs.existsSync(newPath)` guard rejects it and the resource is marked.
    const id = seedFileResource(projectId, 'C:\\Posao\\old2.txt', 'fid-stale')
    fileIdMock.findFileByFileId.mockReturnValue('C:\\Posao\\stale.txt') // not in `present`

    checkMissingFiles()

    const r = getResourceById(id)!
    expect(r.isMissing).toBe(true)
    expect(r.content).toBe('C:\\Posao\\old2.txt') // unchanged
  })

  it('handles a mixed batch in one pass: present + recovered + missing each resolved', () => {
    const present_id = seedFileResource(projectId, 'C:\\Posao\\p.txt', 'fid-p')
    const recover_id = seedFileResource(projectId, 'C:\\Posao\\r-old.txt', 'fid-r')
    const missing_id = seedFileResource(projectId, 'C:\\Posao\\m.txt', 'fid-m')

    present.add('C:\\Posao\\p.txt')
    present.add('C:\\Posao\\r-new.txt')
    fileIdMock.findFileByFileId.mockImplementation((fid: string) =>
      fid === 'fid-r' ? 'C:\\Posao\\r-new.txt' : null,
    )

    checkMissingFiles()

    expect(getResourceById(present_id)!).toMatchObject({ isMissing: false, content: 'C:\\Posao\\p.txt' })
    expect(getResourceById(recover_id)!).toMatchObject({ isMissing: false, content: 'C:\\Posao\\r-new.txt' })
    expect(getResourceById(missing_id)!).toMatchObject({ isMissing: true, content: 'C:\\Posao\\m.txt' })
  })

  it('recovery-trust (NTFS file-id-reuse awareness): repoints to whatever the OS lookup returns, unverified', () => {
    // DOCUMENTED BEHAVIOUR, NOT A BUG TO FIX HERE. checkMissingFiles trusts
    // findFileByFileId's result after only an existence check — no name/content
    // verification. On NTFS a deleted file's id can be recycled onto an unrelated
    // file, so a "resolved" id is not guaranteed to be the *same* file; this test
    // pins the unconditional-trust behaviour so a future hardening is a conscious
    // choice. See the summary's file-id-reuse note.
    const id = seedFileResource(projectId, 'C:\\Posao\\orig.txt', 'fid-reused')
    present.add('C:\\Posao\\unrelated.txt') // a DIFFERENT file the recycled id now resolves to
    fileIdMock.findFileByFileId.mockReturnValue('C:\\Posao\\unrelated.txt')

    checkMissingFiles()

    const r = getResourceById(id)!
    expect(r.content).toBe('C:\\Posao\\unrelated.txt') // repointed, no second-guessing
    expect(r.isMissing).toBe(false)
  })
})
