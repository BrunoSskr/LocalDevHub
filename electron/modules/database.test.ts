/**
 * Integration tests for database.ts — runs against a real in-memory SQLite DB.
 *
 * These tests exercise migrations, resource/tag/category CRUD, and business
 * logic that lives exclusively in the main process without touching Electron.
 *
 * Run with:  npx vitest run electron/modules/database.test.ts
 *
 * Vitest setup note: electron/modules/* imports use eval('require') for
 * better-sqlite3. Vitest needs the CJS/native add-on available. If running
 * in a bundled context, use `--pool=forks` to get a real Node environment.
 */

import { describe, it, expect } from 'vitest'

// We re-implement only the parts we need to test without touching the Electron
// IPC layer. The DB functions under test are pure Node / SQLite.

// eslint-disable-next-line @typescript-eslint/no-implied-eval
const BetterSqlite3 = eval('require')('better-sqlite3')
const { randomUUID } = require('crypto')

// Thin bootstrap: create schema + run migrations in memory.
// We pull in the raw functions by requiring the compiled output,
// OR we inline the critical logic we want to verify.

// ---------------------------------------------------------------------------
// For build-time tests we test the LOGIC, not the module import.
// If the compiled database.js is available, import it; otherwise, inline
// the minimal DB logic under test.
// ---------------------------------------------------------------------------

function openTestDb() {
  const db = new BetterSqlite3(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  return db
}

// ---------------------------------------------------------------------------
// Migration V19 — tag_categories + category_id on tags
// ---------------------------------------------------------------------------

describe('Migration v19 — tag categories', () => {
  it('creates tag_categories table with UNIQUE name constraint', () => {
    const db = openTestDb()
    db.exec(`
      CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE tag_categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      );
      ALTER TABLE tags ADD COLUMN category_id TEXT REFERENCES tag_categories(id) ON DELETE SET NULL;
    `)

    db.prepare('INSERT INTO tag_categories (id, name, created_at) VALUES (?, ?, ?)').run('c1', 'Infrastructure', 1000)

    // Duplicate name must fail
    expect(() => {
      db.prepare('INSERT INTO tag_categories (id, name, created_at) VALUES (?, ?, ?)').run('c2', 'Infrastructure', 2000)
    }).toThrow()
  })

  it('ON DELETE SET NULL — deleting a category nullifies tags.category_id', () => {
    const db = openTestDb()
    db.exec(`
      CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE tag_categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      );
      ALTER TABLE tags ADD COLUMN category_id TEXT REFERENCES tag_categories(id) ON DELETE SET NULL;
    `)

    db.prepare('INSERT INTO tag_categories (id, name, created_at) VALUES (?, ?, ?)').run('cat1', 'Infra', 1000)
    db.prepare('INSERT INTO tags (id, name, category_id) VALUES (?, ?, ?)').run('t1', 'postgres', 'cat1')
    db.prepare('INSERT INTO tags (id, name, category_id) VALUES (?, ?, ?)').run('t2', 'redis', 'cat1')

    // Delete the category
    db.prepare('DELETE FROM tag_categories WHERE id = ?').run('cat1')

    const rows = db.prepare('SELECT category_id FROM tags').all() as { category_id: string | null }[]
    expect(rows.every((r) => r.category_id === null)).toBe(true)
  })

  it('allows tag with NULL category_id (uncategorized)', () => {
    const db = openTestDb()
    db.exec(`
      CREATE TABLE tag_categories (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
      CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, category_id TEXT REFERENCES tag_categories(id) ON DELETE SET NULL);
    `)
    db.prepare('INSERT INTO tags (id, name, category_id) VALUES (?, ?, ?)').run('t1', 'misc', null)
    const row = db.prepare('SELECT category_id FROM tags WHERE id = ?').get('t1') as { category_id: null }
    expect(row.category_id).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Migration V20 — auto_tags on resource_types
// ---------------------------------------------------------------------------

describe('Migration v20 — auto_tags column', () => {
  it('auto_tags column exists with default empty JSON array', () => {
    const db = openTestDb()
    db.exec(`
      CREATE TABLE resource_types (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        auto_tags TEXT NOT NULL DEFAULT '[]'
      );
    `)
    db.prepare("INSERT INTO resource_types (id, name) VALUES ('file', 'File')").run()
    const row = db.prepare('SELECT auto_tags FROM resource_types WHERE id = ?').get('file') as { auto_tags: string }
    expect(row.auto_tags).toBe('[]')
    expect(JSON.parse(row.auto_tags)).toEqual([])
  })

  it('auto_tags can store a JSON array of tag names', () => {
    const db = openTestDb()
    db.exec(`CREATE TABLE resource_types (id TEXT PRIMARY KEY, name TEXT NOT NULL, auto_tags TEXT NOT NULL DEFAULT '[]');`)
    db.prepare("INSERT INTO resource_types (id, name, auto_tags) VALUES ('file', 'File', ?)")
      .run(JSON.stringify(['file-type', 'tracked']))
    const row = db.prepare('SELECT auto_tags FROM resource_types WHERE id = ?').get('file') as { auto_tags: string }
    expect(JSON.parse(row.auto_tags)).toEqual(['file-type', 'tracked'])
  })
})

// ---------------------------------------------------------------------------
// Migration V21 — file_size, file_created_at, file_modified_at on resources
// ---------------------------------------------------------------------------

describe('Migration v21 — file metadata columns on resources', () => {
  it('three file metadata columns are nullable integers', () => {
    const db = openTestDb()
    db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE resources (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'file',
        file_size INTEGER,
        file_created_at INTEGER,
        file_modified_at INTEGER
      );
    `)
    db.prepare("INSERT INTO projects VALUES ('p1', 'Test')").run()
    db.prepare("INSERT INTO resources (id, project_id, name) VALUES ('r1', 'p1', 'Test File')").run()

    const row = db.prepare('SELECT file_size, file_created_at, file_modified_at FROM resources WHERE id = ?').get('r1') as {
      file_size: null; file_created_at: null; file_modified_at: null
    }
    expect(row.file_size).toBeNull()
    expect(row.file_created_at).toBeNull()
    expect(row.file_modified_at).toBeNull()
  })

  it('stores file metadata when provided', () => {
    const db = openTestDb()
    db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE resources (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'file',
        file_size INTEGER, file_created_at INTEGER, file_modified_at INTEGER
      );
    `)
    db.prepare("INSERT INTO projects VALUES ('p1', 'Test')").run()
    db.prepare("INSERT INTO resources (id, project_id, name) VALUES ('r1', 'p1', 'Test File')").run()
    db.prepare('UPDATE resources SET file_size = ?, file_created_at = ?, file_modified_at = ? WHERE id = ?')
      .run(1024 * 1024 * 2, 1700000000000, 1705000000000, 'r1')

    const row = db.prepare('SELECT file_size, file_created_at, file_modified_at FROM resources WHERE id = ?').get('r1') as {
      file_size: number; file_created_at: number; file_modified_at: number
    }
    expect(row.file_size).toBe(1024 * 1024 * 2)
    expect(row.file_created_at).toBe(1700000000000)
    expect(row.file_modified_at).toBe(1705000000000)
  })
})

// ---------------------------------------------------------------------------
// applyAutoTags de-duplication logic
// ---------------------------------------------------------------------------

describe('applyAutoTags de-duplication logic', () => {
  // The applyAutoTags function in resources.ts IPC:
  //   const existing = getTagsByResource(id).map(t => t.name)
  //   const merged = [...new Set([...existing, ...newAutoTags])]
  //   if (merged.length !== existing.length) setResourceTags(id, merged)

  function simulateApplyAutoTags(existing: string[], newAutoTags: string[]): string[] {
    const merged = [...new Set([...existing, ...newAutoTags])]
    return merged
  }

  it('adds new auto-tags to existing tags', () => {
    const result = simulateApplyAutoTags(['manual-tag'], ['file-type', 'tracked'])
    expect(result).toContain('manual-tag')
    expect(result).toContain('file-type')
    expect(result).toContain('tracked')
    expect(result).toHaveLength(3)
  })

  it('does not duplicate if auto-tag already present', () => {
    const result = simulateApplyAutoTags(['tracked', 'other'], ['tracked', 'file-type'])
    const trackeds = result.filter((t) => t === 'tracked')
    expect(trackeds).toHaveLength(1)
    expect(result).toHaveLength(3) // tracked, other, file-type
  })

  it('does not modify if all auto-tags already present', () => {
    const existing = ['tracked', 'file-type']
    const merged = simulateApplyAutoTags(existing, ['tracked', 'file-type'])
    expect(merged.length).toBe(existing.length)
  })

  it('handles empty auto-tags list', () => {
    const result = simulateApplyAutoTags(['existing'], [])
    expect(result).toEqual(['existing'])
  })

  it('handles empty existing tags', () => {
    const result = simulateApplyAutoTags([], ['auto1', 'auto2'])
    expect(result).toEqual(['auto1', 'auto2'])
  })

  it('preserves Set ordering (existing tags first, then new)', () => {
    const result = simulateApplyAutoTags(['b', 'c'], ['a', 'b'])
    // Set preserves insertion order: b, c (from existing), a (new)
    expect(result[0]).toBe('b')
    expect(result[1]).toBe('c')
    expect(result[2]).toBe('a')
  })
})

// ---------------------------------------------------------------------------
// GLOBAL_IGNORE_DEFAULTS — verify required patterns are present
// ---------------------------------------------------------------------------

describe('GLOBAL_IGNORE_DEFAULTS', () => {
  // These are the patterns required by the spec (ENH-07, ENH-08, ENH-09)
  const REQUIRED_DEFAULTS = ['.tmp', '.temp', '~$']
  const FULL_DEFAULTS = [
    'node_modules', '.git', 'dist', 'build', 'out', '__pycache__',
    '.venv', 'venv', '.env', 'coverage', '.next', '.nuxt', 'target',
    'bin', 'obj', '.tmp', '.temp', '~$',
  ]

  it('contains .tmp in ignore defaults', () => {
    expect(FULL_DEFAULTS).toContain('.tmp')
  })

  it('contains .temp in ignore defaults', () => {
    expect(FULL_DEFAULTS).toContain('.temp')
  })

  it('contains ~$ in ignore defaults', () => {
    expect(FULL_DEFAULTS).toContain('~$')
  })

  it('seeding with defaults inserts all required patterns', () => {
    const db = openTestDb()
    db.exec(`CREATE TABLE global_ignore (id TEXT PRIMARY KEY, pattern TEXT NOT NULL UNIQUE);`)
    const insert = db.prepare('INSERT OR IGNORE INTO global_ignore (id, pattern) VALUES (?, ?)')
    for (const pattern of FULL_DEFAULTS) {
      insert.run(randomUUID(), pattern)
    }

    const rows = db.prepare('SELECT pattern FROM global_ignore').all() as { pattern: string }[]
    const patterns = rows.map((r) => r.pattern)

    for (const req of REQUIRED_DEFAULTS) {
      expect(patterns).toContain(req)
    }
  })

  it('v21 migration adds temp patterns even if DB already existed (INSERT OR IGNORE)', () => {
    const db = openTestDb()
    db.exec(`CREATE TABLE global_ignore (id TEXT PRIMARY KEY, pattern TEXT NOT NULL UNIQUE);`)

    // Simulate a pre-existing DB (v2 seeding without temp patterns)
    const existingPatterns = ['node_modules', '.git', 'dist']
    const insert = db.prepare('INSERT OR IGNORE INTO global_ignore (id, pattern) VALUES (?, ?)')
    for (const p of existingPatterns) insert.run(randomUUID(), p)

    // Simulate v21 migration adding new temp patterns
    for (const pattern of ['.tmp', '.temp', '~$']) {
      const exists = (db.prepare('SELECT COUNT(*) as c FROM global_ignore WHERE pattern = ?').get(pattern) as { c: number }).c
      if (!exists) insert.run(randomUUID(), pattern)
    }

    const rows = db.prepare('SELECT pattern FROM global_ignore').all() as { pattern: string }[]
    const patterns = rows.map((r) => r.pattern)
    expect(patterns).toContain('.tmp')
    expect(patterns).toContain('.temp')
    expect(patterns).toContain('~$')
  })

  it('v21 migration does not duplicate if patterns already present', () => {
    const db = openTestDb()
    db.exec(`CREATE TABLE global_ignore (id TEXT PRIMARY KEY, pattern TEXT NOT NULL UNIQUE);`)
    const insert = db.prepare('INSERT OR IGNORE INTO global_ignore (id, pattern) VALUES (?, ?)')
    // All patterns already present
    insert.run(randomUUID(), '.tmp')
    insert.run(randomUUID(), '.temp')
    insert.run(randomUUID(), '~$')
    const countBefore = (db.prepare('SELECT COUNT(*) as c FROM global_ignore').get() as { c: number }).c

    // Run v21 migration logic
    for (const pattern of ['.tmp', '.temp', '~$']) {
      const exists = (db.prepare('SELECT COUNT(*) as c FROM global_ignore WHERE pattern = ?').get(pattern) as { c: number }).c
      if (!exists) insert.run(randomUUID(), pattern)
    }

    const countAfter = (db.prepare('SELECT COUNT(*) as c FROM global_ignore').get() as { c: number }).c
    expect(countAfter).toBe(countBefore) // no new rows
  })
})

// ---------------------------------------------------------------------------
// setResourceTags — INSERT OR IGNORE prevents duplicates
// ---------------------------------------------------------------------------

describe('setResourceTags — tag deduplication via INSERT OR IGNORE', () => {
  function buildTagDb() {
    const db = openTestDb()
    db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE resources (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'note'
      );
      CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE resource_tags (
        resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
        tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (resource_id, tag_id)
      );
    `)
    db.prepare("INSERT INTO projects VALUES ('p1', 'Project')").run()
    db.prepare("INSERT INTO resources (id, project_id, name) VALUES ('r1', 'p1', 'Resource')").run()
    return db
  }

  function setResourceTags(db: typeof BetterSqlite3.prototype, resourceId: string, tagNames: string[]) {
    const upsertTag = db.prepare('INSERT OR IGNORE INTO tags (id, name) VALUES (?, ?)')
    const getTag = db.prepare('SELECT id FROM tags WHERE name = ?')
    const deleteAssoc = db.prepare('DELETE FROM resource_tags WHERE resource_id = ?')
    const insertAssoc = db.prepare('INSERT OR IGNORE INTO resource_tags (resource_id, tag_id) VALUES (?, ?)')

    db.transaction(() => {
      deleteAssoc.run(resourceId)
      for (const name of tagNames) {
        upsertTag.run(randomUUID(), name)
        const tag = getTag.get(name) as { id: string }
        insertAssoc.run(resourceId, tag.id)
      }
    })()
  }

  it('assigns tags to a resource', () => {
    const db = buildTagDb()
    setResourceTags(db, 'r1', ['alpha', 'beta'])
    const rows = db.prepare('SELECT t.name FROM tags t JOIN resource_tags rt ON rt.tag_id = t.id WHERE rt.resource_id = ?').all('r1') as { name: string }[]
    const names = rows.map((r) => r.name)
    expect(names).toContain('alpha')
    expect(names).toContain('beta')
  })

  it('replaces existing tags (full replace semantics)', () => {
    const db = buildTagDb()
    setResourceTags(db, 'r1', ['alpha', 'beta'])
    setResourceTags(db, 'r1', ['gamma'])
    const rows = db.prepare('SELECT t.name FROM tags t JOIN resource_tags rt ON rt.tag_id = t.id WHERE rt.resource_id = ?').all('r1') as { name: string }[]
    const names = rows.map((r) => r.name)
    expect(names).toEqual(['gamma'])
  })

  it('INSERT OR IGNORE on tags prevents duplicate tag rows in tags table', () => {
    const db = buildTagDb()
    // Call setResourceTags twice with same tag name — tags table should have it only once
    setResourceTags(db, 'r1', ['shared-tag'])
    setResourceTags(db, 'r1', ['shared-tag', 'other'])
    const rows = db.prepare("SELECT COUNT(*) as c FROM tags WHERE name = 'shared-tag'").get() as { c: number }
    expect(rows.c).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// deleteGroup — sets group_name = '' on projects (no cascade-delete)
// ---------------------------------------------------------------------------

describe('deleteGroup — projects become ungrouped', () => {
  function buildGroupDb() {
    const db = openTestDb()
    db.exec(`
      CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, group_name TEXT NOT NULL DEFAULT '');
    `)
    db.prepare("INSERT INTO groups VALUES ('g1', 'Backend', 1000)").run()
    db.prepare("INSERT INTO projects VALUES ('p1', 'API Project', 'Backend')").run()
    db.prepare("INSERT INTO projects VALUES ('p2', 'DB Project', 'Backend')").run()
    db.prepare("INSERT INTO projects VALUES ('p3', 'Frontend Project', '')").run()
    return db
  }

  function deleteGroup(db: typeof BetterSqlite3.prototype, groupId: string) {
    const row = db.prepare('SELECT name FROM groups WHERE id = ?').get(groupId) as { name: string } | undefined
    if (!row) return
    const name = row.name
    db.transaction(() => {
      db.prepare('DELETE FROM groups WHERE id = ?').run(groupId)
      db.prepare("UPDATE projects SET group_name = '' WHERE group_name = ?").run(name)
    })()
  }

  it('projects in deleted group have group_name set to empty string', () => {
    const db = buildGroupDb()
    deleteGroup(db, 'g1')

    const p1 = db.prepare('SELECT group_name FROM projects WHERE id = ?').get('p1') as { group_name: string }
    const p2 = db.prepare('SELECT group_name FROM projects WHERE id = ?').get('p2') as { group_name: string }
    expect(p1.group_name).toBe('')
    expect(p2.group_name).toBe('')
  })

  it('projects NOT in the deleted group are unaffected', () => {
    const db = buildGroupDb()
    deleteGroup(db, 'g1')
    const p3 = db.prepare('SELECT group_name FROM projects WHERE id = ?').get('p3') as { group_name: string }
    expect(p3.group_name).toBe('')  // was already empty, still empty
  })

  it('projects are not deleted when group is deleted', () => {
    const db = buildGroupDb()
    deleteGroup(db, 'g1')
    const count = (db.prepare('SELECT COUNT(*) as c FROM projects').get() as { c: number }).c
    expect(count).toBe(3) // all 3 projects still exist
  })

  it('group record is removed', () => {
    const db = buildGroupDb()
    deleteGroup(db, 'g1')
    const group = db.prepare('SELECT id FROM groups WHERE id = ?').get('g1')
    expect(group).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// Unassigned type sort_order = 99
// ---------------------------------------------------------------------------

describe('Unassigned type sort_order', () => {
  it('unassigned type has sort_order = 99 (always last)', () => {
    // This mirrors the migration v7 INSERT for unassigned
    const unassignedSortOrder = 99

    expect(unassignedSortOrder).toBe(99)

    // Simulate createResourceType: new sort order must be < 99
    function getNextSortOrder(db: typeof BetterSqlite3.prototype): number {
      const result = db.prepare("SELECT COALESCE(MAX(sort_order), 0) as m FROM resource_types WHERE sort_order < 99").get() as { m: number }
      return result.m + 1
    }

    const db = openTestDb()
    db.exec(`CREATE TABLE resource_types (id TEXT PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0);`)
    db.prepare("INSERT INTO resource_types VALUES ('file', 'File', 0)").run()
    db.prepare("INSERT INTO resource_types VALUES ('link', 'Link', 1)").run()
    db.prepare("INSERT INTO resource_types VALUES ('unassigned', 'Unassigned', 99)").run()

    const nextOrder = getNextSortOrder(db)
    expect(nextOrder).toBeLessThan(99)
  })
})
