import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type DatabaseType from 'better-sqlite3'

// =============================================================================
// path_file_ids — universal path registration for move/missing tracking
// -----------------------------------------------------------------------------
// The real upsert (registerPath), reads (getPathFileIdsByPath), the uniqueness
// the move/recovery flow leans on (UNIQUE(resource_id, path)), and the
// conflict-driven move (movePathFileIdRecord) — all against the REAL schema via
// initTestDb (no inlined DDL). ./fileId is mocked so registerPath/createResource
// never shell out to fsutil; the parse itself is covered in fileId.test.ts.
//
// The raw-constraint proof needs a second read-write connection (you can't attach
// twice to a private :memory: db), so that block alone runs in file mode.
// =============================================================================

const fileIdMock = vi.hoisted(() => ({
  getFileId: vi.fn((_path: string): string | null => null),
  findFileByFileId: vi.fn((_fileId: string, _drive: string): string | null => null),
}))
vi.mock('./fileId', () => fileIdMock)

// Native CJS addon — load it the way the electron modules / fixtures do so the
// vitest bundler leaves it alone. Used only for the raw second connection below.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const BetterSqlite3 = eval('require')('better-sqlite3') as typeof DatabaseType

import { initTestDb, type TestDb } from '../../test/fixtures/initTestDb'
import {
  createProject,
  createResource,
  registerPath,
  unregisterPath,
  getPathFileIdsByPath,
  getAllPathFileIds,
  movePathFileIdRecord,
} from './database'

/** Seed a project and return a couple of resource ids to hang paths off of. */
function seedResources() {
  const project = createProject({ name: 'P' })
  const r1 = createResource({ projectId: project.id, type: 'note', name: 'R1', content: 'a' })
  const r2 = createResource({ projectId: project.id, type: 'note', name: 'R2', content: 'b' })
  return { projectId: project.id, r1: r1.id, r2: r2.id }
}

describe('registerPath — insert & upsert', () => {
  beforeEach(() => {
    fileIdMock.getFileId.mockReset().mockReturnValue(null)
    initTestDb()
  })

  it('registers a path with the resolved file_id and field_ref', () => {
    const { r1 } = seedResources()
    fileIdMock.getFileId.mockReturnValue('aaa111')

    registerPath(r1, 'content', 'C:\\Posao\\a.txt')

    const rows = getPathFileIdsByPath('C:\\Posao\\a.txt')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      resourceId: r1,
      path: 'C:\\Posao\\a.txt',
      fileId: 'aaa111',
      fieldRef: 'content',
    })
  })

  it('skips registration when fsutil yields no file_id (path not on disk yet)', () => {
    const { r1 } = seedResources()
    fileIdMock.getFileId.mockReturnValue(null)

    registerPath(r1, 'content', 'C:\\Posao\\ghost.txt')

    expect(getPathFileIdsByPath('C:\\Posao\\ghost.txt')).toHaveLength(0)
  })

  it('returns early on an empty path without consulting fsutil', () => {
    const { r1 } = seedResources()

    registerPath(r1, 'content', '')

    expect(fileIdMock.getFileId).not.toHaveBeenCalled()
    expect(getAllPathFileIds()).toHaveLength(0)
  })

  it('upserts in place when the same (resource, path) is re-registered — new file_id, no duplicate', () => {
    const { r1 } = seedResources()

    fileIdMock.getFileId.mockReturnValue('old000')
    registerPath(r1, 'content', 'C:\\Posao\\a.txt')

    // File replaced at the same path → a different NTFS id, and the field_ref moves
    // (e.g. content → a linked-path entry). ON CONFLICT(resource_id, path) updates.
    fileIdMock.getFileId.mockReturnValue('new999')
    registerPath(r1, 'linked:file__linked_paths', 'C:\\Posao\\a.txt')

    const rows = getPathFileIdsByPath('C:\\Posao\\a.txt')
    expect(rows).toHaveLength(1)
    expect(rows[0].fileId).toBe('new999')
    expect(rows[0].fieldRef).toBe('linked:file__linked_paths')
  })
})

describe('getPathFileIdsByPath — the by-path recovery read', () => {
  beforeEach(() => {
    fileIdMock.getFileId.mockReset().mockReturnValue('id-hit')
    initTestDb()
  })

  it('hit: a tracked path returns its mapping', () => {
    const { r1 } = seedResources()
    registerPath(r1, 'content', 'C:\\Posao\\tracked.txt')

    const rows = getPathFileIdsByPath('C:\\Posao\\tracked.txt')
    expect(rows).toHaveLength(1)
    expect(rows[0].resourceId).toBe(r1)
  })

  it('miss: an untracked path returns nothing', () => {
    seedResources()
    expect(getPathFileIdsByPath('C:\\Posao\\never-seen.txt')).toEqual([])
  })
})

describe('movePathFileIdRecord — uniqueness-driven move', () => {
  beforeEach(() => {
    fileIdMock.getFileId.mockReset().mockReturnValue(null)
    initTestDb()
  })

  it('relocates the mapping (path + file_id) to the new location', () => {
    const { r1 } = seedResources()
    fileIdMock.getFileId.mockReturnValue('before')
    registerPath(r1, 'content', 'C:\\Posao\\old.txt')

    fileIdMock.getFileId.mockReturnValue('after')
    movePathFileIdRecord(r1, 'C:\\Posao\\old.txt', 'C:\\Posao\\moved.txt')

    expect(getPathFileIdsByPath('C:\\Posao\\old.txt')).toHaveLength(0)
    const rows = getPathFileIdsByPath('C:\\Posao\\moved.txt')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ resourceId: r1, fileId: 'after' })
  })

  it('on a UNIQUE collision at the destination, drops the stale source row instead of throwing', () => {
    const { r1 } = seedResources()
    // The destination (r1, dest.txt) already has a mapping...
    fileIdMock.getFileId.mockReturnValue('dest-id')
    registerPath(r1, 'linked:file__linked_paths', 'C:\\Posao\\dest.txt')
    // ...and so does the source we're about to move onto it.
    fileIdMock.getFileId.mockReturnValue('src-id')
    registerPath(r1, 'content', 'C:\\Posao\\src.txt')

    expect(() =>
      movePathFileIdRecord(r1, 'C:\\Posao\\src.txt', 'C:\\Posao\\dest.txt'),
    ).not.toThrow()

    // Source row removed; the pre-existing destination row survives unchanged.
    expect(getPathFileIdsByPath('C:\\Posao\\src.txt')).toHaveLength(0)
    const dest = getPathFileIdsByPath('C:\\Posao\\dest.txt')
    expect(dest).toHaveLength(1)
    expect(dest[0].fileId).toBe('dest-id')
  })
})

describe('unregisterPath', () => {
  beforeEach(() => {
    fileIdMock.getFileId.mockReset().mockReturnValue('uid')
    initTestDb()
  })

  it('removes only the (resource, path) mapping it names', () => {
    const { r1 } = seedResources()
    registerPath(r1, 'content', 'C:\\Posao\\keep.txt')
    registerPath(r1, 'content', 'C:\\Posao\\drop.txt')

    unregisterPath(r1, 'C:\\Posao\\drop.txt')

    expect(getPathFileIdsByPath('C:\\Posao\\drop.txt')).toHaveLength(0)
    expect(getPathFileIdsByPath('C:\\Posao\\keep.txt')).toHaveLength(1)
  })
})

describe('UNIQUE(resource_id, path) — the real DDL constraint', () => {
  // File mode + a dedicated read-write connection so we can attempt the raw
  // duplicate INSERT the upsert path never lets through. Resources are seeded via
  // the module (real createResource) so the FK to resources(id) is satisfied.
  let db: TestDb
  let raw: DatabaseType.Database
  let ids: { r1: string; r2: string }

  beforeEach(() => {
    fileIdMock.getFileId.mockReset().mockReturnValue(null)
    db = initTestDb({ file: true })
    ids = seedResources()
    raw = new BetterSqlite3(db.path)
    raw.pragma('busy_timeout = 3000')
    raw.pragma('foreign_keys = ON')
  })

  afterEach(() => {
    try { raw.close() } catch { /* already closed */ }
    db.cleanup()
  })

  const insert = (id: string, resourceId: string, p: string, fileId: string) =>
    raw
      .prepare('INSERT INTO path_file_ids (id, resource_id, path, file_id, field_ref) VALUES (?, ?, ?, ?, ?)')
      .run(id, resourceId, p, fileId, 'content')

  it('rejects a second row for the same (resource_id, path)', () => {
    insert('row-1', ids.r1, 'C:\\Posao\\dup.txt', 'fa')
    expect(() => insert('row-2', ids.r1, 'C:\\Posao\\dup.txt', 'fb')).toThrow(/UNIQUE/i)
  })

  it('allows the same path under a different resource (the pair is unique, not the path)', () => {
    insert('row-1', ids.r1, 'C:\\Posao\\shared.txt', 'fa')
    expect(() => insert('row-2', ids.r2, 'C:\\Posao\\shared.txt', 'fa')).not.toThrow()
    expect(getPathFileIdsByPath('C:\\Posao\\shared.txt')).toHaveLength(2)
  })

  it('allows the same file_id under two different paths (file_id is not unique)', () => {
    // The schema permits more than one path per file_id — so file_id alone cannot
    // resolve to a single mapping; the recovery lookup must tolerate that.
    insert('row-1', ids.r1, 'C:\\Posao\\one.txt', 'sharedid')
    expect(() => insert('row-2', ids.r1, 'C:\\Posao\\two.txt', 'sharedid')).not.toThrow()
  })
})
