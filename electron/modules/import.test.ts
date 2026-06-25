/**
 * Import / export safety on the real schema (initTestDb).
 *
 * Two guarded properties:
 *  - a wrong/partial file must NOT wipe (importAllData validates the payload is a
 *    backup BEFORE the destructive transaction — database.ts), and
 *  - a correct same-version backup restores LOSSLESSLY (the inserts carry every
 *    column export emits).
 *
 * Known gap (tracked separately): tags.category_id is not round-tripped — the
 * export omits the tag_categories table it references, so importing a non-null
 * category_id would be an FK violation. Tags are restored uncategorised.
 */
import { describe, it, expect } from 'vitest'
import { initTestDb } from '../../test/fixtures/initTestDb'
import {
  createProject, createResource, setResourceTags,
  exportAllData, importAllData,
} from './database'

function seedKnownData() {
  const p = createProject({ name: 'Proj A', description: 'd', color: '#378ADD', groupName: '' })
  const r = createResource({ projectId: p.id, type: 'unassigned', name: 'Res A', description: '', content: 'hello', extra: {} })
  setResourceTags(r.id, ['alpha', 'beta'])
  return { p, r }
}

// A backup with EVERY column export emits set to a NON-default value, so a column
// dropped on import shows up as a mismatch (the systemic guard against future
// export-but-not-import column drift). tags.category_id is null — see header.
const RICH: ReturnType<typeof exportAllData> = {
  version: 2,
  exportedAt: 123,
  projects: [{
    id: 'p1', name: 'P', description: 'desc', color: '#abcdef', archived: 0,
    created_at: 111, updated_at: 222, watch_enabled: 1,
    watch_extensions: '[".md"]', watch_whitelist: '["a"]', watch_blacklist: '["b"]',
    root_path: 'C:/x', group_name: 'Backend', is_favourite: 1, sort_order: 7,
  }],
  resources: [{
    id: 'r1', project_id: 'p1', type: 'unassigned', name: 'R', description: 'rd', content: 'rc',
    extra: '{"k":"v"}', is_missing: 0, is_favourite: 1, created_at: 333, updated_at: 444,
    last_accessed_at: 555, added_via_watcher: 1, is_pinned: 1, file_id: 'fid',
    sort_order: 9, file_size: 1024, file_created_at: 666, file_modified_at: 777,
    internal_filepath: 'C:/r', internal_inode_number: '42:99',
  }],
  tags: [{ id: 't1', name: 'alpha', category_id: null }],
  resourceTags: [{ resource_id: 'r1', tag_id: 't1' }],
  globalIgnore: [{ id: 'g1', pattern: 'node_modules' }],
}

describe('export/import full-fidelity round-trip', () => {
  it('restores EVERY column export emits (projects + resources lossless)', () => {
    initTestDb()
    importAllData(RICH)
    const after = exportAllData()
    expect(after.projects).toEqual(RICH.projects)
    expect(after.resources).toEqual(RICH.resources)
    expect(after.tags).toEqual(RICH.tags)
    expect(after.resourceTags).toEqual(RICH.resourceTags)
    expect(after.globalIgnore).toEqual(RICH.globalIgnore)
  })

  it('round-trips data created through the app (export → fresh DB → import)', () => {
    initTestDb()
    seedKnownData()
    const exported = exportAllData()
    initTestDb()
    importAllData(exported)
    const after = exportAllData()
    expect(after.projects).toEqual(exported.projects)
    expect(after.resources).toEqual(exported.resources)
    expect(after.tags).toEqual(exported.tags)
    expect(after.resourceTags).toEqual(exported.resourceTags)
  })
})

describe('import data-loss guards', () => {
  it('rejects a valid-JSON non-backup BEFORE any DELETE runs (no wipe)', () => {
    initTestDb()
    seedKnownData()
    const before = exportAllData()
    // Valid JSON, but not a backup → must throw and leave the DB untouched.
    expect(() => importAllData(JSON.parse('{"note":"not a devhub backup"}'))).toThrow(/invalid backup/i)
    expect(exportAllData().projects).toEqual(before.projects)
    expect(exportAllData().resources).toEqual(before.resources)
    expect(exportAllData().tags).toEqual(before.tags)
  })

  it('rejects a partial backup missing table arrays (stricter than the renderer check)', () => {
    initTestDb()
    seedKnownData()
    const before = exportAllData()
    // Has version + projects + resources (passes the renderer-side check at
    // Settings.tsx) but lacks tags/resourceTags/globalIgnore arrays — still refused.
    expect(() => importAllData(JSON.parse('{"version":2,"projects":[],"resources":[]}'))).toThrow(/invalid backup/i)
    expect(exportAllData().projects).toEqual(before.projects)
  })

  it('rolls back without wiping when the payload violates a constraint mid-insert', () => {
    initTestDb()
    seedKnownData()
    const bad = {
      version: 2, exportedAt: 0,
      projects: [],
      resources: [{
        id: 'x', project_id: 'ghost', type: 'unassigned', name: 'n',
        description: '', content: '', created_at: 0, updated_at: 0,
      }],
      tags: [], resourceTags: [], globalIgnore: [],
    }
    expect(() => importAllData(bad)).toThrow()
    expect(exportAllData().projects).toHaveLength(1)
    expect(exportAllData().resources).toHaveLength(1)
  })

  it('rejects unparseable JSON at the parse step, before importAllData runs', () => {
    initTestDb()
    seedKnownData()
    const before = exportAllData()
    // Mirrors ipc/settings.ts: importAllData(JSON.parse(jsonString)); the parse
    // throws first, so the DB is never touched (the IPC handler turns this into a
    // { success:false } failure shape).
    expect(() => importAllData(JSON.parse('{"projects": ['))).toThrow(SyntaxError)
    expect(exportAllData().projects).toEqual(before.projects)
  })
})
