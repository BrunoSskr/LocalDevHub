/**
 * Drift guard between the SQLite schema's FK cascade edges and the renderer's
 * CASCADE_EXPANSION map (src/types/dataEvents.ts).
 *
 * The emit discipline is "functions emit only tables they explicitly write";
 * ON DELETE CASCADE / SET NULL fallout runs no JS, so the renderer covers it
 * via CASCADE_EXPANSION. If someone adds an FK without updating the map (or
 * vice versa), live views silently go stale — this test makes that a CI
 * failure instead. It boots the REAL schema (initDatabase + all migrations)
 * and enumerates PRAGMA foreign_key_list per table.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { initTestDb, type TestDb } from '../../test/fixtures/initTestDb'
import { CASCADE_EXPANSION } from '../../src/types/dataEvents'
import type { EntityType } from '../../src/types/dataEvents'

// Every schema FK edge with ON DELETE CASCADE / SET NULL must be classified
// here: either the [parentEntity, childEntity] pair CASCADE_EXPANSION must
// cover, or null for tables that are never displayed (no live view to go
// stale). An unclassified edge fails the test.
const EDGE_REQUIREMENTS: Record<string, [EntityType, EntityType] | null> = {
  'resources<-projects': ['project', 'resource'],
  'resource_tags<-resources': ['resource', 'tag'],
  'resource_tags<-tags': ['tag', 'resource'],
  'project_tags<-projects': ['project', 'projectTag'],
  'group_tags<-groups': ['group', 'groupTag'],
  'tags<-tag_categories': ['tagCategory', 'tag'],
  'project_watch_folders<-watch_folders': ['watchFolder', 'watchAssignment'],
  'project_watch_folders<-projects': ['project', 'watchAssignment'],
  'project_tag_category_map<-project_tag_categories': ['projectTagCategory', 'projectTag'],
  'group_tag_category_map<-group_tag_categories': ['groupTagCategory', 'groupTag'],
  // path_file_ids is never displayed; project_type_auto_tags is attribute
  // data signalled as `resourceType updated` by its mutator
  'path_file_ids<-resources': null,
  'project_type_auto_tags<-projects': null,
}

let testDb: TestDb
let schemaEdges: string[] = []

beforeAll(() => {
  testDb = initTestDb({ file: true })
  const conn = testDb.introspect!

  const tables = (
    conn.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>
  ).map((r) => r.name)

  for (const table of tables) {
    const fks = conn.pragma(`foreign_key_list(${JSON.stringify(table)})`) as Array<{
      table: string
      on_delete: string
    }>
    for (const fk of fks) {
      if (fk.on_delete === 'CASCADE' || fk.on_delete === 'SET NULL') {
        schemaEdges.push(`${table}<-${fk.table}`)
      }
    }
  }
  schemaEdges = [...new Set(schemaEdges)]
})

afterAll(() => {
  testDb.cleanup()
})

describe('CASCADE_EXPANSION ↔ schema FK drift guard', () => {
  it('found the expected cascade edges (sanity)', () => {
    expect(schemaEdges.length).toBeGreaterThanOrEqual(10)
  })

  it('every schema cascade edge is classified in EDGE_REQUIREMENTS', () => {
    const unclassified = schemaEdges.filter((e) => !(e in EDGE_REQUIREMENTS))
    expect(
      unclassified,
      `New FK cascade edge(s) in the schema — classify them in this test and, ` +
        `if displayed, add them to CASCADE_EXPANSION in src/types/dataEvents.ts`,
    ).toEqual([])
  })

  it('every classified edge still exists in the schema (no rot)', () => {
    const missing = Object.keys(EDGE_REQUIREMENTS).filter((e) => !schemaEdges.includes(e))
    expect(
      missing,
      `EDGE_REQUIREMENTS lists FK edge(s) the schema no longer has — remove them ` +
        `here and review CASCADE_EXPANSION`,
    ).toEqual([])
  })

  it('CASCADE_EXPANSION covers every displayed cascade edge', () => {
    for (const [edge, requirement] of Object.entries(EDGE_REQUIREMENTS)) {
      if (requirement === null) continue
      const [parent, child] = requirement
      expect(
        CASCADE_EXPANSION[parent],
        `CASCADE_EXPANSION['${parent}'] must include '${child}' (schema edge ${edge})`,
      ).toContain(child)
    }
  })
})
