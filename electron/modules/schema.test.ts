/**
 * Schema-shape drift guard. Boots a fresh DB through the REAL migration chain
 * (initTestDb → initDatabase + all migrations) and asserts the structural
 * invariants the rest of the app relies on. Complements cascadeMap.test.ts,
 * which classifies the FK *edges*; this guards the version + table/column shape.
 *
 * Deliberately not a full column snapshot — that would force a test edit on every
 * intentional schema change. It asserts the final version + the critical tables
 * and a few load-bearing columns.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { initTestDb, type TestDb } from '../../test/fixtures/initTestDb'

const EXPECTED_VERSION = 31

const CRITICAL_TABLES = [
  'projects', 'resources', 'tags', 'resource_tags', 'resource_types',
  'groups', 'watch_folders', 'project_watch_folders', 'tag_categories',
  'path_file_ids', 'global_ignore', 'resources_fts',
]

describe('migration chain + schema shape', () => {
  let testDb: TestDb
  afterEach(() => testDb?.cleanup())

  it('runs the full migration chain from scratch to the expected version', () => {
    // initTestDb throwing here would mean a migration errored on a fresh DB.
    testDb = initTestDb({ file: true })
    const version = testDb.introspect!.pragma('user_version', { simple: true })
    expect(version).toBe(EXPECTED_VERSION)
  })

  it('creates the critical tables', () => {
    testDb = initTestDb({ file: true })
    const tables = (testDb.introspect!
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>).map((r) => r.name)
    for (const t of CRITICAL_TABLES) {
      expect(tables, `missing table: ${t}`).toContain(t)
    }
  })

  it('has the load-bearing columns on key tables', () => {
    testDb = initTestDb({ file: true })
    const cols = (table: string) =>
      (testDb.introspect!.pragma(`table_info(${table})`) as Array<{ name: string }>).map((c) => c.name)

    expect(cols('resources')).toEqual(
      expect.arrayContaining(['project_id', 'type', 'extra', 'file_id', 'is_missing', 'file_size']),
    )
    expect(cols('projects')).toEqual(expect.arrayContaining(['group_name', 'sort_order', 'archived']))
    expect(cols('tags')).toEqual(expect.arrayContaining(['category_id']))
    expect(cols('resource_types')).toEqual(expect.arrayContaining(['auto_tags', 'sort_order']))
  })

  it('keeps foreign keys enforceable (pragma on, FK edges present)', () => {
    testDb = initTestDb({ file: true })
    // The module connection enables foreign_keys; the schema must actually carry
    // the resources→projects edge cascadeMap relies on.
    const fks = testDb.introspect!.pragma('foreign_key_list(resources)') as Array<{ table: string }>
    expect(fks.some((fk) => fk.table === 'projects')).toBe(true)
  })
})
