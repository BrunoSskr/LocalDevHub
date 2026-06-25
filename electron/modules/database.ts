// Type-only import: TypeScript erases this entirely, so Rollup never sees it.
// The runtime value is loaded below via eval to keep it out of static analysis.
import type Database from 'better-sqlite3'

// eval('require') is invisible to Rollup's static import graph — the native
// addon's bindings resolver needs the real node_modules path at runtime, which
// only works when it is NOT bundled inline.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const BetterSqlite3 = eval('require')('better-sqlite3') as typeof Database
import { randomUUID } from 'crypto'
import * as fs from 'fs'
import { getFileId } from './fileId'
import { emitDataChanged, suppressDataEvents } from './dataBus'
import type {
  Project,
  Resource,
  Tag,
  ResourceType,
  ResourceTypeDefinition,
  TypeField,
  WatchFolder,
  ProjectWatchFolder,
  WatcherEvent,
  GlobalIgnoreEntry,
  TagAutoApply,
  TagStats,
  ProjectTagCategory,
  ProjectTagEntry,
  ProjectTagStats,
  GroupTagCategory,
  GroupTagEntry,
  GroupTagStats,
  CreateProjectInput,
  UpdateProjectInput,
  CreateResourceInput,
  UpdateResourceInput,
  CreateTypeInput,
  UpdateTypeInput,
  SearchFilters,
} from '../../src/types/index'

type BindParam = string | number | bigint | Buffer | null

let db: Database.Database

const GLOBAL_IGNORE_DEFAULTS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '__pycache__',
  '.venv',
  'venv',
  '.env',
  'coverage',
  '.next',
  '.nuxt',
  'target',
  'bin',
  'obj',
  '.tmp',
  '.temp',
  '~$',
]

// ---------------------------------------------------------------------------
// Row mappers
// ---------------------------------------------------------------------------

function getProjectTagNames(projectId: string): string[] {
  return (
    db
      .prepare('SELECT name FROM project_tags WHERE project_id = ? ORDER BY name')
      .all(projectId) as Array<{ name: string }>
  ).map((r) => r.name)
}

function rowToProject(row: Record<string, unknown>): Project {
  return {
    id: row.id as string,
    name: row.name as string,
    description: row.description as string,
    color: row.color as string,
    rootPath: (row.root_path as string | null) ?? '',
    archived: row.archived === 1,
    isFavourite: row.is_favourite === 1,
    groupName: (row.group_name as string | null) ?? '',
    projectTags: getProjectTagNames(row.id as string),
    createdAt: row.created_at as number,
    updatedAt: row.updated_at as number,
  }
}

function rowToResource(row: Record<string, unknown>, tags: Tag[] = []): Resource {
  return {
    id: row.id as string,
    projectId: row.project_id as string,
    type: row.type as ResourceType,
    name: row.name as string,
    description: row.description as string,
    content: row.content as string,
    extra: row.extra ? (JSON.parse(row.extra as string) as Record<string, string>) : {},
    isMissing: row.is_missing === 1,
    isFavourite: row.is_favourite === 1,
    isPinned: row.is_pinned === 1,
    addedViaWatcher: row.added_via_watcher === 1,
    fileId: (row.file_id as string | null) ?? '',
    fileSize: (row.file_size as number | null) ?? null,
    fileCreatedAt: (row.file_created_at as number | null) ?? null,
    fileModifiedAt: (row.file_modified_at as number | null) ?? null,
    internalFilepath: (row.internal_filepath as string | null) ?? '',
    internalInodeNumber: (row.internal_inode_number as string | null) ?? '',
    createdAt: row.created_at as number,
    updatedAt: row.updated_at as number,
    lastAccessedAt: (row.last_accessed_at as number | null) ?? null,
    tags,
  }
}

function getTagsForResource(resourceId: string): Tag[] {
  return db
    .prepare(
      `SELECT t.id, t.name FROM tags t
       INNER JOIN resource_tags rt ON rt.tag_id = t.id
       WHERE rt.resource_id = ?
       ORDER BY t.name`,
    )
    .all(resourceId) as Tag[]
}

function resourceWithTags(row: Record<string, unknown>): Resource {
  return rowToResource(row, getTagsForResource(row.id as string))
}

// ---------------------------------------------------------------------------
// Schema initialisation (Phase 1 base tables — no watcher columns)
// ---------------------------------------------------------------------------

function createInitialSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      color       TEXT NOT NULL DEFAULT '#378ADD',
      archived    INTEGER NOT NULL DEFAULT 0,
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resources (
      id               TEXT PRIMARY KEY,
      project_id       TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      type             TEXT NOT NULL,
      name             TEXT NOT NULL,
      description      TEXT NOT NULL DEFAULT '',
      content          TEXT NOT NULL DEFAULT '',
      extra            TEXT NOT NULL DEFAULT '',
      is_missing       INTEGER NOT NULL DEFAULT 0,
      is_favourite     INTEGER NOT NULL DEFAULT 0,
      created_at       INTEGER NOT NULL,
      updated_at       INTEGER NOT NULL,
      last_accessed_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS tags (
      id   TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS resource_tags (
      resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (resource_id, tag_id)
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS resources_fts USING fts5(
      name,
      description,
      content,
      content='resources',
      content_rowid='rowid'
    );

    CREATE TRIGGER IF NOT EXISTS resources_ai AFTER INSERT ON resources BEGIN
      INSERT INTO resources_fts(rowid, name, description, content)
      VALUES (new.rowid, new.name, new.description, new.content);
    END;

    CREATE TRIGGER IF NOT EXISTS resources_ad AFTER DELETE ON resources BEGIN
      INSERT INTO resources_fts(resources_fts, rowid, name, description, content)
      VALUES ('delete', old.rowid, old.name, old.description, old.content);
    END;

    CREATE TRIGGER IF NOT EXISTS resources_au AFTER UPDATE ON resources BEGIN
      INSERT INTO resources_fts(resources_fts, rowid, name, description, content)
      VALUES ('delete', old.rowid, old.name, old.description, old.content);
      INSERT INTO resources_fts(rowid, name, description, content)
      VALUES (new.rowid, new.name, new.description, new.content);
    END;
  `)
}

// ---------------------------------------------------------------------------
// Migrations
// ---------------------------------------------------------------------------

function seedGlobalIgnore(d: Database.Database): void {
  const count = (d.prepare('SELECT COUNT(*) as c FROM global_ignore').get() as { c: number }).c
  if (count > 0) return
  const insert = d.prepare('INSERT OR IGNORE INTO global_ignore (id, pattern) VALUES (?, ?)')
  for (const pattern of GLOBAL_IGNORE_DEFAULTS) {
    insert.run(randomUUID(), pattern)
  }
}

function runMigrations(d: Database.Database): void {
  const version = d.pragma('user_version', { simple: true }) as number

  if (version < 2) {
    d.exec(`
      ALTER TABLE projects ADD COLUMN watch_enabled INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE projects ADD COLUMN watch_extensions TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE projects ADD COLUMN watch_whitelist TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE projects ADD COLUMN watch_blacklist TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE resources ADD COLUMN added_via_watcher INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE IF NOT EXISTS global_ignore (
        id      TEXT PRIMARY KEY,
        pattern TEXT NOT NULL UNIQUE
      );
    `)
    seedGlobalIgnore(d)
    d.pragma('user_version = 2')
  }

  if (version < 3) {
    d.exec(`ALTER TABLE projects ADD COLUMN root_path TEXT NOT NULL DEFAULT '';`)
    d.pragma('user_version = 3')
  }

  if (version < 4) {
    d.exec(`ALTER TABLE resources ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;`)
    d.pragma('user_version = 4')
  }

  if (version < 5) {
    d.exec(`
      ALTER TABLE projects ADD COLUMN group_name TEXT NOT NULL DEFAULT '';
      CREATE TABLE IF NOT EXISTS project_tags (
        id          TEXT PRIMARY KEY,
        project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name        TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_project_tags_project ON project_tags(project_id);
    `)
    d.pragma('user_version = 5')
  }

  if (version < 6) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS resource_types (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL UNIQUE,
        color       TEXT NOT NULL DEFAULT '#888780',
        description TEXT NOT NULL DEFAULT '',
        is_builtin  INTEGER NOT NULL DEFAULT 0,
        sort_order  INTEGER NOT NULL DEFAULT 0,
        fields      TEXT NOT NULL DEFAULT '[]'
      );
    `)
    const insert = d.prepare(
      `INSERT OR IGNORE INTO resource_types (id, name, color, description, is_builtin, sort_order, fields) VALUES (?, ?, ?, '', 1, ?, ?)`
    )
    const builtins: Array<{ id: string; name: string; color: string; sort: number; fields: TypeField[] }> = [
      {
        id: 'file', name: 'File', color: '#378ADD', sort: 0,
        fields: [
          { id: 'content', name: 'File path', key: 'content', type: 'path', required: true, deletable: false },
          { id: 'how_to_run', name: 'How to run', key: 'how_to_run', type: 'text', required: false, deletable: false },
        ],
      },
      {
        id: 'link', name: 'Link', color: '#1D9E75', sort: 1,
        fields: [
          { id: 'content', name: 'URL', key: 'content', type: 'url', required: true, deletable: false },
        ],
      },
      {
        id: 'credential', name: 'Credential', color: '#EF9F27', sort: 2,
        fields: [
          { id: 'content', name: 'Connection info', key: 'content', type: 'textarea', required: true, deletable: false },
        ],
      },
      {
        id: 'note', name: 'Note', color: '#7F77DD', sort: 3,
        fields: [
          { id: 'content', name: 'Content', key: 'content', type: 'textarea', required: false, deletable: false },
        ],
      },
    ]
    for (const t of builtins) {
      insert.run(t.id, t.name, t.color, t.sort, JSON.stringify(t.fields))
    }
    d.pragma('user_version = 6')
  }

  if (version < 7) {
    d.exec(`ALTER TABLE resource_types ADD COLUMN abbreviation TEXT NOT NULL DEFAULT '';`)
    d.exec(`
      UPDATE resource_types SET abbreviation = 'FILE' WHERE id = 'file';
      UPDATE resource_types SET abbreviation = 'LINK' WHERE id = 'link';
      UPDATE resource_types SET abbreviation = 'CRED' WHERE id = 'credential';
      UPDATE resource_types SET abbreviation = 'NOTE' WHERE id = 'note';
    `)
    d.prepare(
      `INSERT OR IGNORE INTO resource_types (id, name, abbreviation, color, description, is_builtin, sort_order, fields)
       VALUES ('unassigned', 'Unassigned', '?', '#888780', '', 1, 99, '[]')`
    ).run()
    d.pragma('user_version = 7')
  }

  if (version < 8) {
    d.exec(`ALTER TABLE resource_types ADD COLUMN copy_field_key TEXT DEFAULT NULL;`)
    d.exec(`
      UPDATE resource_types SET copy_field_key = 'content' WHERE id IN ('file', 'link', 'credential', 'note');
    `)
    d.pragma('user_version = 8')
  }

  if (version < 9) {
    d.exec(`ALTER TABLE resources ADD COLUMN file_id TEXT NOT NULL DEFAULT '';`)
    d.pragma('user_version = 9')
  }

  if (version < 10) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS path_file_ids (
        id          TEXT PRIMARY KEY,
        resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
        path        TEXT NOT NULL,
        file_id     TEXT NOT NULL,
        field_ref   TEXT NOT NULL,
        UNIQUE(resource_id, path)
      );
      CREATE INDEX IF NOT EXISTS idx_path_file_ids_path ON path_file_ids(path);
      CREATE INDEX IF NOT EXISTS idx_path_file_ids_resource ON path_file_ids(resource_id);
    `)
    d.pragma('user_version = 10')
  }

  if (version < 11) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS groups (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      );
    `)
    const existingNames = (
      d.prepare(`SELECT DISTINCT group_name FROM projects WHERE group_name != ''`).all() as Array<{ group_name: string }>
    ).map((r) => r.group_name)
    const insertGroup = d.prepare(`INSERT OR IGNORE INTO groups (id, name, created_at) VALUES (?, ?, ?)`)
    const now = Date.now()
    for (const name of existingNames) {
      insertGroup.run(randomUUID(), name, now)
    }
    d.pragma('user_version = 11')
  }

  if (version < 12) {
    d.exec(`ALTER TABLE resource_types ADD COLUMN open_field_key TEXT DEFAULT NULL;`)
    d.pragma('user_version = 12')
  }

  if (version < 13) {
    d.exec(`ALTER TABLE projects ADD COLUMN is_favourite INTEGER NOT NULL DEFAULT 0;`)
    d.pragma('user_version = 13')
  }

  if (version < 14) {
    d.exec(`
      ALTER TABLE resources ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE groups ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
    `)
    // Assign initial sort_orders to resources within each project+type (preserve tier order)
    const resourceRows = d.prepare(`
      SELECT id,
             ROW_NUMBER() OVER (
               PARTITION BY project_id, type
               ORDER BY is_favourite DESC, is_pinned DESC, updated_at DESC
             ) AS rn
      FROM resources
    `).all() as { id: string; rn: number }[]
    const updateResourceOrder = d.prepare('UPDATE resources SET sort_order = ? WHERE id = ?')
    d.transaction(() => {
      for (const row of resourceRows) updateResourceOrder.run(row.rn, row.id)
    })()
    // Assign initial sort_orders to groups (alphabetical)
    const groupRows = d.prepare('SELECT id FROM groups ORDER BY name').all() as { id: string }[]
    const updateGroupOrder = d.prepare('UPDATE groups SET sort_order = ? WHERE id = ?')
    d.transaction(() => {
      groupRows.forEach((g, i) => updateGroupOrder.run(i + 1, g.id))
    })()
    d.pragma('user_version = 14')
  }

  if (version < 15) {
    const builtinRows = d.prepare("SELECT id, fields FROM resource_types WHERE is_builtin = 1 AND id != 'unassigned'").all() as { id: string; fields: string }[]
    const updateFields = d.prepare('UPDATE resource_types SET fields = ? WHERE id = ?')
    d.transaction(() => {
      for (const row of builtinRows) {
        const fields = JSON.parse(row.fields || '[]') as TypeField[]
        const updated = fields.map((f) => ({ ...f, deletable: true }))
        updateFields.run(JSON.stringify(updated), row.id)
      }
    })()
    d.pragma('user_version = 15')
  }

  if (version < 16) {
    // Set openFieldKey for file (path) and link (url) so double-click is driven by field type
    d.exec(`
      UPDATE resource_types SET open_field_key = 'content' WHERE id IN ('file', 'link');
    `)
    // Add hidden: true to credential content field, renderMarkdown: true to note content field
    // Add linked_files field (key: linked_paths) to note and credential types
    const updateFieldsStmt = d.prepare('UPDATE resource_types SET fields = ? WHERE id = ?')
    const typeRows = d.prepare("SELECT id, fields FROM resource_types WHERE id IN ('credential', 'note')").all() as { id: string; fields: string }[]
    d.transaction(() => {
      for (const row of typeRows) {
        const fields = JSON.parse(row.fields || '[]') as TypeField[]
        const updated = fields.map((f) => {
          if (f.key === 'content') {
            if (row.id === 'credential') return { ...f, hidden: true }
            if (row.id === 'note') return { ...f, renderMarkdown: true }
          }
          return f
        })
        // Add linked_files field if not already present
        if (!updated.some((f) => f.key === 'linked_paths')) {
          updated.push({
            id: 'linked_paths',
            name: 'Linked files',
            key: 'linked_paths',
            type: 'linked_files',
            required: false,
            deletable: false,
          })
        }
        updateFieldsStmt.run(JSON.stringify(updated), row.id)
      }
    })()
    d.pragma('user_version = 16')
  }

  if (version < 17) {
    d.exec(`ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;`)
    // Assign initial sort_orders within each group (alphabetical order)
    const projectRows = d.prepare(`
      SELECT id,
             ROW_NUMBER() OVER (
               PARTITION BY group_name
               ORDER BY name
             ) AS rn
      FROM projects
    `).all() as { id: string; rn: number }[]
    const updateOrder = d.prepare('UPDATE projects SET sort_order = ? WHERE id = ?')
    d.transaction(() => {
      for (const row of projectRows) updateOrder.run(row.rn, row.id)
    })()
    d.pragma('user_version = 17')
  }

  if (version < 18) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS group_tags (
        id       TEXT PRIMARY KEY,
        group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        name     TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_group_tags_group ON group_tags(group_id);
    `)
    d.pragma('user_version = 18')
  }

  if (version < 19) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS tag_categories (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      );
      ALTER TABLE tags ADD COLUMN category_id TEXT REFERENCES tag_categories(id) ON DELETE SET NULL;
    `)
    d.pragma('user_version = 19')
  }

  if (version < 20) {
    d.exec(`ALTER TABLE resource_types ADD COLUMN auto_tags TEXT NOT NULL DEFAULT '[]';`)
    d.pragma('user_version = 20')
  }

  if (version < 21) {
    d.exec(`
      ALTER TABLE resources ADD COLUMN file_size INTEGER;
      ALTER TABLE resources ADD COLUMN file_created_at INTEGER;
      ALTER TABLE resources ADD COLUMN file_modified_at INTEGER;
    `)
    // Seed new temp-file ignore patterns (only if not already present)
    const insertIgnore = d.prepare('INSERT OR IGNORE INTO global_ignore (id, pattern) VALUES (?, ?)')
    for (const pattern of ['.tmp', '.temp', '~$']) {
      const exists = (d.prepare('SELECT COUNT(*) as c FROM global_ignore WHERE pattern = ?').get(pattern) as { c: number }).c
      if (!exists) insertIgnore.run(randomUUID(), pattern)
    }
    d.pragma('user_version = 21')
  }

  if (version < 22) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS watch_folders (
        id         TEXT PRIMARY KEY,
        path       TEXT NOT NULL,
        label      TEXT NOT NULL DEFAULT '',
        extensions TEXT NOT NULL DEFAULT '[]',
        blacklist  TEXT NOT NULL DEFAULT '[]',
        depth      INTEGER NOT NULL DEFAULT 10,
        enabled    INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_watch_folders (
        id           TEXT PRIMARY KEY,
        folder_id    TEXT NOT NULL REFERENCES watch_folders(id) ON DELETE CASCADE,
        project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        default_tags TEXT NOT NULL DEFAULT '[]',
        enabled      INTEGER NOT NULL DEFAULT 1,
        created_at   INTEGER NOT NULL,
        UNIQUE(folder_id, project_id)
      );

      CREATE INDEX IF NOT EXISTS idx_pwf_folder   ON project_watch_folders(folder_id);
      CREATE INDEX IF NOT EXISTS idx_pwf_project  ON project_watch_folders(project_id);

      CREATE TABLE IF NOT EXISTS watcher_events (
        id            TEXT PRIMARY KEY,
        folder_id     TEXT NOT NULL,
        project_id    TEXT NOT NULL,
        resource_id   TEXT,
        event_type    TEXT NOT NULL,
        file_path     TEXT NOT NULL,
        file_name     TEXT NOT NULL,
        assigned_type TEXT,
        assigned_tags TEXT NOT NULL DEFAULT '[]',
        created_at    INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_we_folder  ON watcher_events(folder_id);
      CREATE INDEX IF NOT EXISTS idx_we_project ON watcher_events(project_id);
      CREATE INDEX IF NOT EXISTS idx_we_time    ON watcher_events(created_at DESC);
    `)

    // Migrate existing watcher config from projects table
    const projectRows = d
      .prepare(`SELECT id, root_path, watch_enabled, watch_extensions, watch_whitelist, watch_blacklist FROM projects`)
      .all() as Array<{
        id: string
        root_path: string
        watch_enabled: number
        watch_extensions: string
        watch_whitelist: string
        watch_blacklist: string
      }>

    const insertFolder = d.prepare(
      `INSERT INTO watch_folders (id, path, label, extensions, blacklist, depth, enabled, created_at) VALUES (?, ?, ?, ?, ?, 10, 1, ?)`
    )
    const insertAssignment = d.prepare(
      `INSERT OR IGNORE INTO project_watch_folders (id, folder_id, project_id, default_tags, enabled, created_at) VALUES (?, ?, ?, '[]', 1, ?)`
    )
    const now = Date.now()

    d.transaction(() => {
      for (const p of projectRows) {
        if (!p.watch_enabled) continue
        const whitelist = JSON.parse(p.watch_whitelist || '[]') as string[]
        const extensions = p.watch_extensions || '[]'
        const blacklist = p.watch_blacklist || '[]'
        const paths = whitelist.length > 0 ? whitelist : (p.root_path ? [p.root_path] : [])
        for (const folderPath of paths) {
          if (!folderPath) continue
          const folderId = randomUUID()
          const label = folderPath.split(/[\\/]/).filter(Boolean).pop() ?? folderPath
          insertFolder.run(folderId, folderPath, label, extensions, blacklist, now)
          insertAssignment.run(randomUUID(), folderId, p.id, now)
        }
      }
    })()

    d.pragma('user_version = 22')
  }

  if (version < 23) {
    db.transaction(() => {
      db.exec(`ALTER TABLE watcher_events ADD COLUMN notes TEXT NOT NULL DEFAULT '';`)
    })()
    d.pragma('user_version = 23')
  }

  if (version < 24) {
    db.transaction(() => {
      db.exec(`ALTER TABLE project_watch_folders ADD COLUMN default_type TEXT;`)
      db.exec(`ALTER TABLE project_watch_folders ADD COLUMN extension_types TEXT NOT NULL DEFAULT '{}';`)
    })()
    d.pragma('user_version = 24')
  }

  if (version < 25) {
    db.transaction(() => {
      db.exec(`ALTER TABLE watch_folders ADD COLUMN folder_file_id TEXT NOT NULL DEFAULT '';`)
    })()
    d.pragma('user_version = 25')
  }

  if (version < 26) {
    db.transaction(() => {
      db.exec(`ALTER TABLE project_watch_folders ADD COLUMN classification_context TEXT NOT NULL DEFAULT '';`)
    })()
    d.pragma('user_version = 26')
  }

  if (version < 27) {
    db.transaction(() => {
      db.exec(`ALTER TABLE tag_categories ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;`)
      const catRows = db.prepare('SELECT id FROM tag_categories ORDER BY name').all() as { id: string }[]
      const updateOrder = db.prepare('UPDATE tag_categories SET sort_order = ? WHERE id = ?')
      catRows.forEach((c, i) => updateOrder.run(i + 1, c.id))
    })()
    d.pragma('user_version = 27')
  }

  if (version < 28) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS project_tag_categories (
        id TEXT NOT NULL PRIMARY KEY,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS project_tag_category_map (
        name TEXT NOT NULL PRIMARY KEY,
        category_id TEXT NOT NULL REFERENCES project_tag_categories(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS group_tag_categories (
        id TEXT NOT NULL PRIMARY KEY,
        name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS group_tag_category_map (
        name TEXT NOT NULL PRIMARY KEY,
        category_id TEXT NOT NULL REFERENCES group_tag_categories(id) ON DELETE CASCADE
      );
    `)
    d.pragma('user_version = 28')
  }

  if (version < 29) {
    db.transaction(() => {
      db.exec(`ALTER TABLE watch_folders ADD COLUMN extension_types TEXT NOT NULL DEFAULT '{}';`)
      db.exec(`ALTER TABLE watch_folders ADD COLUMN default_type TEXT;`)
      db.exec(`ALTER TABLE watch_folders ADD COLUMN classification_context TEXT NOT NULL DEFAULT '';`)
    })()
    d.pragma('user_version = 29')
  }

  if (version < 30) {
    d.exec(`
      ALTER TABLE resources ADD COLUMN internal_filepath TEXT NOT NULL DEFAULT '';
      ALTER TABLE resources ADD COLUMN internal_inode_number TEXT NOT NULL DEFAULT '';
    `)
    d.pragma('user_version = 30')
  }

  if (version < 31) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS project_type_auto_tags (
        project_id TEXT NOT NULL,
        type_id    TEXT NOT NULL,
        auto_tags  TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY (project_id, type_id),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );
    `)
    d.pragma('user_version = 31')
  }
}

// ---------------------------------------------------------------------------
// Public init
// ---------------------------------------------------------------------------

export function initDatabase(dbPath: string): void {
  db = new BetterSqlite3(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  createInitialSchema()
  runMigrations(db)
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export function getProjects(): Project[] {
  return (db.prepare('SELECT * FROM projects ORDER BY sort_order ASC, name ASC').all() as Record<string, unknown>[]).map(
    rowToProject,
  )
}

export function getProjectById(id: string): Project | null {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  return row ? rowToProject(row) : null
}

export function createProject(data: CreateProjectInput): Project {
  const now = Date.now()
  const id = randomUUID()
  db.prepare(
    `INSERT INTO projects (id, name, description, color, root_path, group_name, archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
  ).run(id, data.name, data.description ?? '', data.color ?? '#378ADD', data.rootPath ?? '', data.groupName ?? '', now, now)
  if (data.groupName) {
    const inserted = db
      .prepare(`INSERT OR IGNORE INTO groups (id, name, created_at) VALUES (?, ?, ?)`)
      .run(randomUUID(), data.groupName, now).changes > 0
    if (inserted) emitGroupCreatedByName(data.groupName)
  }
  if (data.projectTags?.length) {
    setProjectTags(id, data.projectTags)
  }
  const created = getProjectById(id)!
  emitDataChanged('project', 'created', { records: [created] })
  return created
}

function emitGroupCreatedByName(name: string): void {
  const row = db.prepare('SELECT * FROM groups WHERE name = ?').get(name) as
    | { id: string; name: string; created_at: number }
    | undefined
  if (row) {
    emitDataChanged('group', 'created', {
      records: [{ id: row.id, name: row.name, createdAt: row.created_at, tags: [] }],
    })
  }
}

export function updateProject(id: string, data: UpdateProjectInput): Project {
  const fields: string[] = []
  const values: BindParam[] = []

  if (data.name !== undefined) {
    fields.push('name = ?')
    values.push(data.name)
  }
  if (data.description !== undefined) {
    fields.push('description = ?')
    values.push(data.description)
  }
  if (data.color !== undefined) {
    fields.push('color = ?')
    values.push(data.color)
  }
  if (data.rootPath !== undefined) {
    fields.push('root_path = ?')
    values.push(data.rootPath)
  }
  if (data.archived !== undefined) {
    fields.push('archived = ?')
    values.push(data.archived ? 1 : 0)
  }
  if (data.groupName !== undefined) {
    fields.push('group_name = ?')
    values.push(data.groupName)
    if (data.groupName) {
      const inserted = db
        .prepare(`INSERT OR IGNORE INTO groups (id, name, created_at) VALUES (?, ?, ?)`)
        .run(randomUUID(), data.groupName, Date.now()).changes > 0
      if (inserted) emitGroupCreatedByName(data.groupName)
    }
  }

  fields.push('updated_at = ?')
  values.push(Date.now())
  values.push(id)

  db.prepare(`UPDATE projects SET ${fields.join(', ')} WHERE id = ?`).run(...values)
  const updated = getProjectById(id)!
  emitDataChanged('project', 'updated', { records: [updated] })
  return updated
}

export function deleteProject(id: string): void {
  db.prepare('DELETE FROM projects WHERE id = ?').run(id)
  emitDataChanged('project', 'deleted', { ids: [id] })
}

export function getProjectTags(projectId: string): string[] {
  return getProjectTagNames(projectId)
}

function setTagsForEntity(table: string, fkCol: string, entityId: string, tags: string[]): void {
  const del = db.prepare(`DELETE FROM ${table} WHERE ${fkCol} = ?`)
  const ins = db.prepare(`INSERT INTO ${table} (id, ${fkCol}, name) VALUES (?, ?, ?)`)
  db.transaction(() => {
    del.run(entityId)
    for (const name of tags) ins.run(randomUUID(), entityId, name)
  })()
}

export function setProjectTags(projectId: string, tags: string[]): void {
  setTagsForEntity('project_tags', 'project_id', projectId, tags)
  emitDataChanged('projectTag', 'updated', { ids: tags.length > 0 ? tags : ['*'] })
  emitDataChanged('project', 'updated', { ids: [projectId] })
}

export function getAllProjectTagNames(): string[] {
  return (
    db.prepare('SELECT DISTINCT name FROM project_tags ORDER BY name').all() as Array<{ name: string }>
  ).map((r) => r.name)
}

export function getGroupNames(): string[] {
  return (
    db.prepare(`SELECT name FROM groups ORDER BY name`).all() as Array<{ name: string }>
  ).map((r) => r.name)
}

export interface GroupRecord {
  id: string
  name: string
  createdAt: number
  tags: string[]
}

function getGroupTagNames(groupId: string): string[] {
  return (
    db.prepare('SELECT name FROM group_tags WHERE group_id = ? ORDER BY name').all(groupId) as Array<{ name: string }>
  ).map((r) => r.name)
}

export function getGroups(): GroupRecord[] {
  return (
    db.prepare(`SELECT * FROM groups ORDER BY sort_order, name`).all() as Array<{ id: string; name: string; created_at: number }>
  ).map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, tags: getGroupTagNames(r.id) }))
}

export function createGroup(name: string): GroupRecord {
  const id = randomUUID()
  const now = Date.now()
  const inserted = db
    .prepare(`INSERT OR IGNORE INTO groups (id, name, created_at) VALUES (?, ?, ?)`)
    .run(id, name, now).changes > 0
  const row = db.prepare(`SELECT * FROM groups WHERE name = ?`).get(name) as { id: string; name: string; created_at: number }
  const record: GroupRecord = { id: row.id, name: row.name, createdAt: row.created_at, tags: getGroupTagNames(row.id) }
  if (inserted) emitDataChanged('group', 'created', { records: [record] })
  return record
}

export function getGroupTags(groupId: string): string[] {
  return getGroupTagNames(groupId)
}

export function setGroupTags(groupId: string, tags: string[]): void {
  setTagsForEntity('group_tags', 'group_id', groupId, tags)
  emitDataChanged('groupTag', 'updated', { ids: tags.length > 0 ? tags : ['*'] })
  emitDataChanged('group', 'updated', { ids: [groupId] })
}

export function getAllGroupTagNames(): string[] {
  return (
    db.prepare('SELECT DISTINCT name FROM group_tags ORDER BY name').all() as Array<{ name: string }>
  ).map((r) => r.name)
}

export function getResourcesByGroup(groupId: string): Resource[] {
  const rows = db.prepare(`
    SELECT r.* FROM resources r
    JOIN projects p ON r.project_id = p.id
    JOIN groups g ON g.name = p.group_name
    WHERE g.id = ?
    ORDER BY r.sort_order, r.updated_at DESC
  `).all(groupId) as Record<string, unknown>[]
  return rows.map(resourceWithTags)
}

export function getAttentionItemsByGroup(groupId: string): Resource[] {
  const rows = db.prepare(`
    SELECT r.* FROM resources r
    JOIN projects p ON r.project_id = p.id
    JOIN groups g ON g.name = p.group_name
    WHERE g.id = ?
      AND (r.added_via_watcher = 1 OR r.is_missing = 1)
    ORDER BY r.created_at DESC
  `).all(groupId) as Record<string, unknown>[]
  return rows.map(resourceWithTags)
}

export function getRecentResourcesByGroup(groupId: string, limit = 6): Resource[] {
  const rows = db.prepare(`
    SELECT r.* FROM resources r
    JOIN projects p ON r.project_id = p.id
    JOIN groups g ON g.name = p.group_name
    WHERE g.id = ?
      AND r.last_accessed_at IS NOT NULL
    ORDER BY r.last_accessed_at DESC
    LIMIT ?
  `).all(groupId, limit) as Record<string, unknown>[]
  return rows.map(resourceWithTags)
}

function projectIdsInGroup(groupName: string): string[] {
  return (
    db.prepare('SELECT id FROM projects WHERE group_name = ?').all(groupName) as Array<{ id: string }>
  ).map((r) => r.id)
}

export function renameGroup(id: string, newName: string): void {
  const row = db.prepare(`SELECT name FROM groups WHERE id = ?`).get(id) as { name: string } | undefined
  if (!row) return
  const oldName = row.name
  const affectedProjects = projectIdsInGroup(oldName)
  db.transaction(() => {
    db.prepare(`UPDATE groups SET name = ? WHERE id = ?`).run(newName, id)
    db.prepare(`UPDATE projects SET group_name = ?, updated_at = ? WHERE group_name = ?`).run(newName, Date.now(), oldName)
  })()
  emitDataChanged('group', 'updated', { records: [{ id, name: newName }] })
  if (affectedProjects.length > 0) emitDataChanged('project', 'updated', { ids: affectedProjects })
}

// deleteProjects: when true, the group's projects (and, via ON DELETE CASCADE,
// their resources, tags and watch assignments) are deleted with the group.
// When false (default), projects are kept and moved to Ungrouped.
export function deleteGroup(id: string, deleteProjects = false): void {
  const row = db.prepare(`SELECT name FROM groups WHERE id = ?`).get(id) as { name: string } | undefined
  if (!row) return
  const name = row.name
  const affectedProjects = projectIdsInGroup(name)
  db.transaction(() => {
    if (deleteProjects) {
      const del = db.prepare('DELETE FROM projects WHERE id = ?')
      for (const pid of affectedProjects) del.run(pid)
    } else {
      db.prepare(`UPDATE projects SET group_name = '', updated_at = ? WHERE group_name = ?`).run(Date.now(), name)
    }
    db.prepare(`DELETE FROM groups WHERE id = ?`).run(id)
  })()
  emitDataChanged('group', 'deleted', { ids: [id] })
  if (affectedProjects.length > 0) {
    emitDataChanged('project', deleteProjects ? 'deleted' : 'updated', { ids: affectedProjects })
  }
}

function reorderEntitiesByIds(table: string, ids: string[]): void {
  const stmt = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`)
  db.transaction(() => {
    ids.forEach((id, idx) => { stmt.run(idx + 1, id) })
  })()
}

export function reorderGroups(orderedIds: string[]): void {
  reorderEntitiesByIds('groups', orderedIds)
  emitDataChanged('group', 'updated', { ids: orderedIds })
}

export function reorderProjectsInGroup(projectIds: string[]): void {
  reorderEntitiesByIds('projects', projectIds)
  emitDataChanged('project', 'updated', { ids: projectIds })
}

function flipBooleanColumn(table: string, col: string, id: string, currentValue: boolean): void {
  db.prepare(`UPDATE ${table} SET ${col} = ?, updated_at = ? WHERE id = ?`)
    .run(currentValue ? 0 : 1, Date.now(), id)
}

export function toggleProjectFavourite(id: string): Project {
  const current = getProjectById(id)
  if (!current) throw new Error(`Project not found: ${id}`)
  flipBooleanColumn('projects', 'is_favourite', id, current.isFavourite)
  const updated = getProjectById(id)!
  emitDataChanged('project', 'updated', { records: [updated] })
  return updated
}

export function getFavouriteProjects(): Project[] {
  return (
    db.prepare('SELECT * FROM projects WHERE is_favourite = 1 ORDER BY name').all() as Record<string, unknown>[]
  ).map(rowToProject)
}

// ---------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------

export function getResourcesByProject(projectId: string): Resource[] {
  const rows = db
    .prepare('SELECT * FROM resources WHERE project_id = ? ORDER BY sort_order, updated_at DESC')
    .all(projectId) as Record<string, unknown>[]
  return rows.map(resourceWithTags)
}

export function getResourceById(id: string): Resource | null {
  const row = db.prepare('SELECT * FROM resources WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  return row ? resourceWithTags(row) : null
}

// Captures filesystem identity for a file or folder.
// Uses bigint stat to avoid precision loss on 64-bit Windows NTFS File IDs.
// inodeNumber = "${dev}:${ino}" composite — stable across rename/move within same volume.
// Returns empty inodeNumber when stat fails or ino is unavailable (0n).
function captureInternalIdentity(filePath: string): { filepath: string; inodeNumber: string } {
  try {
    const stat = fs.statSync(filePath, { bigint: true })
    const inodeNumber = stat.ino > 0n ? `${stat.dev}:${stat.ino}` : ''
    return { filepath: filePath, inodeNumber }
  } catch {
    return { filepath: filePath, inodeNumber: '' }
  }
}

// Resolves the authoritative source path for a resource being created.
// Used to populate file metadata and internal identity at every entry point.
function resolveSourcePath(data: CreateResourceInput): string | undefined {
  if (data.filePath) return data.filePath
  if (data.content && (hasPathOpenField(data.type) || data.addedViaWatcher)) return data.content
  return undefined
}

function hasPathOpenField(typeId: string): boolean {
  const typeDef = getResourceTypeById(typeId)
  if (!typeDef?.openFieldKey) return false
  const field = typeDef.fields.find((f) => f.key === typeDef.openFieldKey)
  return field?.type === 'path'
}

function getPathOpenFieldTypeIds(): string[] {
  return getResourceTypes()
    .filter((t) => {
      if (!t.openFieldKey) return false
      const field = t.fields.find((f) => f.key === t.openFieldKey)
      return field?.type === 'path'
    })
    .map((t) => t.id)
}

function readFileStats(filePath: string): { size: number; createdAt: number; modifiedAt: number } | null {
  try {
    const s = fs.statSync(filePath)
    return { size: s.size, createdAt: s.birthtimeMs, modifiedAt: s.mtimeMs }
  } catch {
    return null
  }
}

export function createResource(data: CreateResourceInput): Resource {
  const now = Date.now()
  const id = randomUUID()
  const maxRow = db.prepare(
    'SELECT COALESCE(MAX(sort_order), 0) AS m FROM resources WHERE project_id = ? AND type = ?',
  ).get(data.projectId, data.type) as { m: number }
  const sortOrder = maxRow.m + 1
  db.prepare(
    `INSERT INTO resources
       (id, project_id, type, name, description, content, extra,
        is_missing, is_favourite, is_pinned, added_via_watcher, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    data.projectId,
    data.type,
    data.name,
    data.description ?? '',
    data.content ?? '',
    JSON.stringify(data.extra ?? {}),
    data.isFavourite ? 1 : 0,
    data.isPinned ? 1 : 0,
    data.addedViaWatcher ? 1 : 0,
    sortOrder,
    now,
    now,
  )
  // file_id tracked only for path-open-field types (existing path-tracker behaviour)
  if (hasPathOpenField(data.type) && data.content) {
    const fileId = getFileId(data.content)
    console.log(`[FileID] createResource: id=${id}, path="${data.content}", got fileId=${fileId ?? '(null)'}`)
    if (fileId) {
      db.prepare('UPDATE resources SET file_id = ? WHERE id = ?').run(fileId, id)
    }
  }
  // file size + dates: any resource whose source file path is known (Part A)
  // internal identity: same scope, every entry point (Part B)
  const sourcePath = resolveSourcePath(data)
  if (sourcePath) {
    const stats = readFileStats(sourcePath)
    if (stats) {
      db.prepare('UPDATE resources SET file_size = ?, file_created_at = ?, file_modified_at = ? WHERE id = ?')
        .run(stats.size, stats.createdAt, stats.modifiedAt, id)
    }
    const identity = captureInternalIdentity(sourcePath)
    db.prepare('UPDATE resources SET internal_filepath = ?, internal_inode_number = ? WHERE id = ?')
      .run(identity.filepath, identity.inodeNumber, id)
  }
  emitDataChanged('resource', 'created', { ids: [id] })
  return getResourceById(id)!
}

export function updateResource(id: string, data: UpdateResourceInput): Resource {
  const fields: string[] = []
  const values: BindParam[] = []

  if (data.type !== undefined) {
    fields.push('type = ?')
    values.push(data.type)
  }
  if (data.name !== undefined) {
    fields.push('name = ?')
    values.push(data.name)
  }
  if (data.description !== undefined) {
    fields.push('description = ?')
    values.push(data.description)
  }
  if (data.content !== undefined) {
    fields.push('content = ?')
    values.push(data.content)
  }
  if (data.extra !== undefined) {
    fields.push('extra = ?')
    values.push(JSON.stringify(data.extra))
  }
  if (data.isMissing !== undefined) {
    fields.push('is_missing = ?')
    values.push(data.isMissing ? 1 : 0)
  }
  if (data.isFavourite !== undefined) {
    fields.push('is_favourite = ?')
    values.push(data.isFavourite ? 1 : 0)
  }
  if (data.isPinned !== undefined) {
    fields.push('is_pinned = ?')
    values.push(data.isPinned ? 1 : 0)
  }
  if (data.clearAddedViaWatcher) {
    fields.push('added_via_watcher = 0')
  }

  fields.push('updated_at = ?')
  values.push(Date.now())
  values.push(id)

  db.prepare(`UPDATE resources SET ${fields.join(', ')} WHERE id = ?`).run(...values)
  if (data.content !== undefined || data.type !== undefined) {
    const updated = db.prepare('SELECT type, content, file_id, added_via_watcher FROM resources WHERE id = ?').get(id) as
      | { type: string; content: string; file_id: string; added_via_watcher: number }
      | undefined
    if (updated) {
      const pathToUse = data.content ?? updated.content
      if (pathToUse) {
        if (hasPathOpenField(updated.type)) {
          const fileId = getFileId(pathToUse)
          console.log(`[FileID] updateResource: id=${id}, path="${pathToUse}", got fileId=${fileId ?? '(null)'}`)
          db.prepare('UPDATE resources SET file_id = ? WHERE id = ?').run(fileId ?? '', id)
        }
        if (hasPathOpenField(updated.type) || updated.added_via_watcher === 1) {
          const stats = readFileStats(pathToUse)
          if (stats) {
            db.prepare('UPDATE resources SET file_size = ?, file_created_at = ?, file_modified_at = ? WHERE id = ?')
              .run(stats.size, stats.createdAt, stats.modifiedAt, id)
          }
          const identity = captureInternalIdentity(pathToUse)
          db.prepare('UPDATE resources SET internal_filepath = ?, internal_inode_number = ? WHERE id = ?')
            .run(identity.filepath, identity.inodeNumber, id)
        }
      }
    }
  }
  emitDataChanged('resource', 'updated', { ids: [id] })
  return getResourceById(id)!
}

export function deleteResource(id: string): void {
  db.prepare('DELETE FROM resources WHERE id = ?').run(id)
  emitDataChanged('resource', 'deleted', { ids: [id] })
}

export function reorderResources(projectId: string, typeId: string, orderedIds: string[]): void {
  const stmt = db.prepare('UPDATE resources SET sort_order = ? WHERE id = ? AND project_id = ? AND type = ?')
  db.transaction(() => {
    orderedIds.forEach((id, idx) => { stmt.run(idx + 1, id, projectId, typeId) })
  })()
  emitDataChanged('resource', 'updated', { ids: orderedIds })
}

export function touchResource(id: string): void {
  db.prepare('UPDATE resources SET last_accessed_at = ? WHERE id = ?').run(Date.now(), id)
  emitDataChanged('resource', 'updated', { ids: [id] })
}

export function togglePin(resourceId: string): Resource {
  const current = getResourceById(resourceId)
  if (!current) throw new Error(`Resource not found: ${resourceId}`)
  flipBooleanColumn('resources', 'is_pinned', resourceId, current.isPinned)
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
  return getResourceById(resourceId)!
}

export function toggleFavourite(resourceId: string): Resource {
  const current = getResourceById(resourceId)
  if (!current) throw new Error(`Resource not found: ${resourceId}`)
  flipBooleanColumn('resources', 'is_favourite', resourceId, current.isFavourite)
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
  return getResourceById(resourceId)!
}

export function getFavouritesByProject(projectId: string): Resource[] {
  const rows = db
    .prepare('SELECT * FROM resources WHERE project_id = ? AND is_favourite = 1 ORDER BY updated_at DESC')
    .all(projectId) as Record<string, unknown>[]
  return rows.map(resourceWithTags)
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export function getAllTags(): Tag[] {
  return db.prepare('SELECT * FROM tags ORDER BY name').all() as Tag[]
}

/** Returns only tags that are referenced by at least one resource. Foundation for Batch 6 tag stats. */
export function getTagsInUse(): Tag[] {
  return db
    .prepare(
      `SELECT DISTINCT t.id, t.name FROM tags t
       INNER JOIN resource_tags rt ON rt.tag_id = t.id
       ORDER BY t.name`,
    )
    .all() as Tag[]
}

export interface TagWithCount {
  id: string
  name: string
  count: number
}

export function getAllTagsWithCounts(): TagWithCount[] {
  return db.prepare(`
    SELECT t.id, t.name, COUNT(rt.resource_id) as count
    FROM tags t
    LEFT JOIN resource_tags rt ON t.id = rt.tag_id
    GROUP BY t.id
    ORDER BY count DESC
  `).all() as TagWithCount[]
}

export function renameTag(id: string, newName: string): void {
  db.prepare('UPDATE tags SET name = ? WHERE id = ?').run(newName, id)
  emitDataChanged('tag', 'updated', { records: [{ id, name: newName }] })
}

export function deleteTag(id: string): void {
  db.prepare('DELETE FROM tags WHERE id = ?').run(id)
  emitDataChanged('tag', 'deleted', { ids: [id] })
}

export function getSuggestedTags(projectId: string, extension?: string, type?: ResourceType): string[] {
  const params: BindParam[] = [projectId]
  const subQueries: string[] = [
    `SELECT t.name, COUNT(*) as freq
     FROM tags t
     JOIN resource_tags rt ON rt.tag_id = t.id
     JOIN resources r ON r.id = rt.resource_id
     WHERE r.project_id = ?
     GROUP BY t.name`,
  ]

  if (extension) {
    const ext = extension.startsWith('.') ? extension : `.${extension}`
    params.push(`%${ext}`)
    subQueries.push(
      `SELECT t.name, COUNT(*) as freq
       FROM tags t
       JOIN resource_tags rt ON rt.tag_id = t.id
       JOIN resources r ON r.id = rt.resource_id
       WHERE LOWER(r.name) LIKE LOWER(?)
       GROUP BY t.name`,
    )
  }

  if (type) {
    params.push(type)
    subQueries.push(
      `SELECT t.name, COUNT(*) as freq
       FROM tags t
       JOIN resource_tags rt ON rt.tag_id = t.id
       JOIN resources r ON r.id = rt.resource_id
       WHERE r.type = ?
       GROUP BY t.name`,
    )
  }

  const rows = db.prepare(`
    SELECT name, SUM(freq) as total FROM (
      ${subQueries.join(' UNION ALL ')}
    ) sub
    GROUP BY name
    ORDER BY total DESC
    LIMIT 5
  `).all(...params) as Array<{ name: string; total: number }>
  return rows.map((r) => r.name)
}

export function getTagsByResource(resourceId: string): Tag[] {
  return getTagsForResource(resourceId)
}

// ---------------------------------------------------------------------------
// Tag categories
// ---------------------------------------------------------------------------

export interface TagCategory {
  id: string
  name: string
  sortOrder: number
  createdAt: number
}

export interface TagWithCountAndCategory {
  id: string
  name: string
  count: number
  categoryId: string | null
}

export function getAllTagCategories(): TagCategory[] {
  return (
    db.prepare('SELECT * FROM tag_categories ORDER BY sort_order, name').all() as Array<{ id: string; name: string; sort_order: number; created_at: number }>
  ).map((r) => ({ id: r.id, name: r.name, sortOrder: r.sort_order, createdAt: r.created_at }))
}

export function createTagCategory(name: string): TagCategory {
  const id = randomUUID()
  const now = Date.now()
  const maxRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM tag_categories').get() as { m: number }
  const sortOrder = maxRow.m + 1
  db.prepare('INSERT INTO tag_categories (id, name, sort_order, created_at) VALUES (?, ?, ?, ?)').run(id, name, sortOrder, now)
  const created = { id, name, sortOrder, createdAt: now }
  emitDataChanged('tagCategory', 'created', { records: [created] })
  return created
}

export function reorderTagCategories(orderedIds: string[]): void {
  reorderEntitiesByIds('tag_categories', orderedIds)
  emitDataChanged('tagCategory', 'updated', { ids: orderedIds })
}

export function renameTagCategory(id: string, name: string): void {
  db.prepare('UPDATE tag_categories SET name = ? WHERE id = ?').run(name, id)
  emitDataChanged('tagCategory', 'updated', { ids: [id] })
}

export function deleteTagCategory(id: string): void {
  db.prepare('DELETE FROM tag_categories WHERE id = ?').run(id)
  emitDataChanged('tagCategory', 'deleted', { ids: [id] })
}

export function assignTagToCategory(tagId: string, categoryId: string | null): void {
  db.prepare('UPDATE tags SET category_id = ? WHERE id = ?').run(categoryId, tagId)
  emitDataChanged('tag', 'updated', { ids: [tagId] })
}

export function getAllTagsWithCategories(): TagWithCountAndCategory[] {
  const rows = db.prepare(`
    SELECT t.id, t.name, t.category_id, COUNT(rt.resource_id) as count
    FROM tags t
    LEFT JOIN resource_tags rt ON t.id = rt.tag_id
    GROUP BY t.id
    ORDER BY t.name
  `).all() as Array<{ id: string; name: string; category_id: string | null; count: number }>
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    count: r.count,
    categoryId: r.category_id,
  }))
}

export function getTagStats(tagId: string): TagStats {
  const tagRow = db.prepare('SELECT name FROM tags WHERE id = ?').get(tagId) as { name: string } | undefined
  if (!tagRow) {
    return { usageCount: 0, resources: [], projects: [], groups: [], coOccurring: [], directProjects: [], directGroups: [], autoApply: { resourceTypes: [], watchersGlobal: [], watchersByExtension: [] } }
  }
  const tagName = tagRow.name

  // Resources using this tag (reuses the resource_tags → resources join from Batch 3)
  const resourceRows = db.prepare(`
    SELECT r.* FROM resources r
    JOIN resource_tags rt ON r.id = rt.resource_id
    WHERE rt.tag_id = ?
    ORDER BY r.name
  `).all(tagId) as Record<string, unknown>[]
  const resources = resourceRows.map(resourceWithTags)
  const uniqueProjectIds = [...new Set(resources.map((r) => r.projectId))]
  const projects: Array<{ id: string; name: string }> = uniqueProjectIds.length > 0
    ? (db.prepare(
        `SELECT id, name FROM projects WHERE id IN (${uniqueProjectIds.map(() => '?').join(',')}) ORDER BY name`
      ).all(...uniqueProjectIds) as Array<{ id: string; name: string }>)
    : []
  const groups: Array<{ id: string; name: string }> = uniqueProjectIds.length > 0
    ? (db.prepare(
        `SELECT id, name FROM groups WHERE name IN (SELECT DISTINCT group_name FROM projects WHERE id IN (${uniqueProjectIds.map(() => '?').join(',')}) AND group_name != '') ORDER BY name`
      ).all(...uniqueProjectIds) as Array<{ id: string; name: string }>)
    : []

  // (a) Resource types that list this tag in autoTags
  const allTypes = getResourceTypes()
  const autoTagTypes = allTypes.filter((t) => t.autoTags.includes(tagName))
  const autoTagTypeIds = new Set(autoTagTypes.map((t) => t.id))

  // All project watch folder assignments (for both global and extension checks)
  const allAssignments = (
    db.prepare('SELECT * FROM project_watch_folders').all() as Record<string, unknown>[]
  ).map(rowToProjectWatchFolder)

  // (b) Watchers global: folders where any assignment has this tag in defaultTags
  const globalFolderIds = new Set<string>()
  for (const a of allAssignments) {
    if (a.defaultTags.includes(tagName)) globalFolderIds.add(a.folderId)
  }
  const watchersGlobal = [...globalFolderIds]
    .map((id) => getWatchFolderById(id))
    .filter((f): f is WatchFolder => f !== null)

  // (c) Watchers by extension: assignments where an extensionTypes entry maps to an auto-tag type
  const seen = new Set<string>()
  const watchersByExtension: TagAutoApply['watchersByExtension'] = []
  for (const a of allAssignments) {
    for (const [ext, typeId] of Object.entries(a.extensionTypes)) {
      if (autoTagTypeIds.has(typeId)) {
        const key = `${a.folderId}:${ext}`
        if (!seen.has(key)) {
          seen.add(key)
          const folder = getWatchFolderById(a.folderId)
          if (folder) watchersByExtension.push({ folder, extension: ext })
        }
      }
    }
  }

  const coOccurring = db.prepare(`
    SELECT t2.id, t2.name, COUNT(*) as count
    FROM resource_tags rt1
    JOIN resource_tags rt2 ON rt1.resource_id = rt2.resource_id
    JOIN tags t2 ON rt2.tag_id = t2.id
    WHERE rt1.tag_id = ? AND rt2.tag_id != ?
    GROUP BY t2.id, t2.name
    ORDER BY count DESC
    LIMIT 10
  `).all(tagId, tagId) as Array<{ id: string; name: string; count: number }>

  const directProjects = db.prepare(`
    SELECT DISTINCT p.id, p.name
    FROM projects p
    JOIN project_tags pt ON pt.project_id = p.id
    WHERE pt.name = ?
    ORDER BY p.name
  `).all(tagName) as Array<{ id: string; name: string }>

  const directGroups = db.prepare(`
    SELECT DISTINCT g.id, g.name
    FROM groups g
    JOIN group_tags gt ON gt.group_id = g.id
    WHERE gt.name = ?
    ORDER BY g.name
  `).all(tagName) as Array<{ id: string; name: string }>

  return {
    usageCount: resources.length,
    resources,
    projects,
    groups,
    coOccurring,
    directProjects,
    directGroups,
    autoApply: { resourceTypes: autoTagTypes, watchersGlobal, watchersByExtension },
  }
}

export function getMultiResourceTagStats(tagIds: string[]): { resources: Resource[]; projects: Array<{ id: string; name: string }>; groups: Array<{ id: string; name: string }> } {
  if (tagIds.length === 0) return { resources: [], projects: [], groups: [] }
  const placeholders = tagIds.map(() => '?').join(', ')
  const resourceRows = db.prepare(`
    SELECT r.* FROM resources r
    JOIN resource_tags rt ON r.id = rt.resource_id
    WHERE rt.tag_id IN (${placeholders})
    GROUP BY r.id
    HAVING COUNT(DISTINCT rt.tag_id) = ?
    ORDER BY r.name
  `).all(...(tagIds as BindParam[]), tagIds.length) as Record<string, unknown>[]
  const resources = resourceRows.map(resourceWithTags)
  const uniqueProjectIds = [...new Set(resources.map((r) => r.projectId))]
  const projects: Array<{ id: string; name: string }> = uniqueProjectIds.length > 0
    ? (db.prepare(
        `SELECT id, name FROM projects WHERE id IN (${uniqueProjectIds.map(() => '?').join(', ')}) ORDER BY name`
      ).all(...(uniqueProjectIds as BindParam[])) as Array<{ id: string; name: string }>)
    : []
  const groups: Array<{ id: string; name: string }> = uniqueProjectIds.length > 0
    ? (db.prepare(
        `SELECT id, name FROM groups WHERE name IN (SELECT DISTINCT group_name FROM projects WHERE id IN (${uniqueProjectIds.map(() => '?').join(', ')}) AND group_name != '') ORDER BY name`
      ).all(...(uniqueProjectIds as BindParam[])) as Array<{ id: string; name: string }>)
    : []
  return { resources, projects, groups }
}

export function setResourceTags(resourceId: string, tagNames: string[]): void {
  const upsertTag = db.prepare('INSERT OR IGNORE INTO tags (id, name) VALUES (?, ?)')
  const getTag = db.prepare('SELECT id FROM tags WHERE name = ?')
  const deleteAssoc = db.prepare('DELETE FROM resource_tags WHERE resource_id = ?')
  const insertAssoc = db.prepare('INSERT OR IGNORE INTO resource_tags (resource_id, tag_id) VALUES (?, ?)')

  const createdTags: Tag[] = []
  db.transaction(() => {
    deleteAssoc.run(resourceId)
    for (const name of tagNames) {
      const inserted = upsertTag.run(randomUUID(), name).changes > 0
      const tag = getTag.get(name) as { id: string }
      if (inserted) createdTags.push({ id: tag.id, name })
      insertAssoc.run(resourceId, tag.id)
    }
  })()
  if (createdTags.length > 0) emitDataChanged('tag', 'created', { records: createdTags })
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
}

// ---------------------------------------------------------------------------
// Project tag categories
// ---------------------------------------------------------------------------

export function getAllProjectTagsWithCategories(): ProjectTagEntry[] {
  const rows = db.prepare(`
    SELECT pt.name, COUNT(DISTINCT pt.project_id) as count, ptcm.category_id
    FROM project_tags pt
    LEFT JOIN project_tag_category_map ptcm ON ptcm.name = pt.name
    GROUP BY pt.name
    ORDER BY pt.name
  `).all() as Array<{ name: string; count: number; category_id: string | null }>
  return rows.map((r) => ({ name: r.name, count: r.count, categoryId: r.category_id }))
}

export function getAllProjectTagCategories(): ProjectTagCategory[] {
  return (
    db.prepare('SELECT * FROM project_tag_categories ORDER BY sort_order, name').all() as Array<{ id: string; name: string; sort_order: number; created_at: number }>
  ).map((r) => ({ id: r.id, name: r.name, sortOrder: r.sort_order, createdAt: r.created_at }))
}

export function createProjectTagCategory(name: string): ProjectTagCategory {
  const id = randomUUID()
  const now = Date.now()
  const maxRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM project_tag_categories').get() as { m: number }
  const sortOrder = maxRow.m + 1
  db.prepare('INSERT INTO project_tag_categories (id, name, sort_order, created_at) VALUES (?, ?, ?, ?)').run(id, name, sortOrder, now)
  emitDataChanged('projectTagCategory', 'created', { ids: [id] })
  return { id, name, sortOrder, createdAt: now }
}

export function reorderProjectTagCategories(orderedIds: string[]): void {
  reorderEntitiesByIds('project_tag_categories', orderedIds)
  emitDataChanged('projectTagCategory', 'updated', { ids: orderedIds })
}

export function renameProjectTagCategory(id: string, name: string): void {
  db.prepare('UPDATE project_tag_categories SET name = ? WHERE id = ?').run(name, id)
  emitDataChanged('projectTagCategory', 'updated', { ids: [id] })
}

export function deleteProjectTagCategory(id: string): void {
  db.prepare('DELETE FROM project_tag_categories WHERE id = ?').run(id)
  emitDataChanged('projectTagCategory', 'deleted', { ids: [id] })
}

export function assignProjectTagToCategory(tagName: string, categoryId: string | null): void {
  if (categoryId === null) {
    db.prepare('DELETE FROM project_tag_category_map WHERE name = ?').run(tagName)
  } else {
    db.prepare('INSERT OR REPLACE INTO project_tag_category_map (name, category_id) VALUES (?, ?)').run(tagName, categoryId)
  }
  emitDataChanged('projectTag', 'updated', { ids: [tagName] })
}

export function renameProjectTag(oldName: string, newName: string): void {
  db.transaction(() => {
    db.prepare('UPDATE project_tags SET name = ? WHERE name = ?').run(newName, oldName)
    db.prepare('UPDATE project_tag_category_map SET name = ? WHERE name = ?').run(newName, oldName)
  })()
  emitDataChanged('projectTag', 'updated', { ids: [oldName, newName] })
}

export function deleteProjectTag(name: string): void {
  db.transaction(() => {
    db.prepare('DELETE FROM project_tags WHERE name = ?').run(name)
    db.prepare('DELETE FROM project_tag_category_map WHERE name = ?').run(name)
  })()
  emitDataChanged('projectTag', 'deleted', { ids: [name] })
}

export function getProjectTagStats(tagName: string): ProjectTagStats {
  const projects = db.prepare(`
    SELECT DISTINCT p.id, p.name
    FROM projects p
    JOIN project_tags pt ON pt.project_id = p.id
    WHERE pt.name = ?
    ORDER BY p.name
  `).all(tagName) as Array<{ id: string; name: string }>

  const coOccurring = db.prepare(`
    SELECT pt2.name, COUNT(DISTINCT pt2.project_id) as count
    FROM project_tags pt1
    JOIN project_tags pt2 ON pt1.project_id = pt2.project_id
    WHERE pt1.name = ? AND pt2.name != ?
    GROUP BY pt2.name
    ORDER BY count DESC
    LIMIT 10
  `).all(tagName, tagName) as Array<{ name: string; count: number }>

  return { usageCount: projects.length, projects, coOccurring }
}

// ---------------------------------------------------------------------------
// Group tag categories
// ---------------------------------------------------------------------------

export function getAllGroupTagsWithCategories(): GroupTagEntry[] {
  const rows = db.prepare(`
    SELECT gt.name, COUNT(DISTINCT gt.group_id) as count, gtcm.category_id
    FROM group_tags gt
    LEFT JOIN group_tag_category_map gtcm ON gtcm.name = gt.name
    GROUP BY gt.name
    ORDER BY gt.name
  `).all() as Array<{ name: string; count: number; category_id: string | null }>
  return rows.map((r) => ({ name: r.name, count: r.count, categoryId: r.category_id }))
}

export function getAllGroupTagCategories(): GroupTagCategory[] {
  return (
    db.prepare('SELECT * FROM group_tag_categories ORDER BY sort_order, name').all() as Array<{ id: string; name: string; sort_order: number; created_at: number }>
  ).map((r) => ({ id: r.id, name: r.name, sortOrder: r.sort_order, createdAt: r.created_at }))
}

export function createGroupTagCategory(name: string): GroupTagCategory {
  const id = randomUUID()
  const now = Date.now()
  const maxRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM group_tag_categories').get() as { m: number }
  const sortOrder = maxRow.m + 1
  db.prepare('INSERT INTO group_tag_categories (id, name, sort_order, created_at) VALUES (?, ?, ?, ?)').run(id, name, sortOrder, now)
  emitDataChanged('groupTagCategory', 'created', { ids: [id] })
  return { id, name, sortOrder, createdAt: now }
}

export function reorderGroupTagCategories(orderedIds: string[]): void {
  reorderEntitiesByIds('group_tag_categories', orderedIds)
  emitDataChanged('groupTagCategory', 'updated', { ids: orderedIds })
}

export function renameGroupTagCategory(id: string, name: string): void {
  db.prepare('UPDATE group_tag_categories SET name = ? WHERE id = ?').run(name, id)
  emitDataChanged('groupTagCategory', 'updated', { ids: [id] })
}

export function deleteGroupTagCategory(id: string): void {
  db.prepare('DELETE FROM group_tag_categories WHERE id = ?').run(id)
  emitDataChanged('groupTagCategory', 'deleted', { ids: [id] })
}

export function assignGroupTagToCategory(tagName: string, categoryId: string | null): void {
  if (categoryId === null) {
    db.prepare('DELETE FROM group_tag_category_map WHERE name = ?').run(tagName)
  } else {
    db.prepare('INSERT OR REPLACE INTO group_tag_category_map (name, category_id) VALUES (?, ?)').run(tagName, categoryId)
  }
  emitDataChanged('groupTag', 'updated', { ids: [tagName] })
}

export function renameGroupTag(oldName: string, newName: string): void {
  db.transaction(() => {
    db.prepare('UPDATE group_tags SET name = ? WHERE name = ?').run(newName, oldName)
    db.prepare('UPDATE group_tag_category_map SET name = ? WHERE name = ?').run(newName, oldName)
  })()
  emitDataChanged('groupTag', 'updated', { ids: [oldName, newName] })
}

export function deleteGroupTag(name: string): void {
  db.transaction(() => {
    db.prepare('DELETE FROM group_tags WHERE name = ?').run(name)
    db.prepare('DELETE FROM group_tag_category_map WHERE name = ?').run(name)
  })()
  emitDataChanged('groupTag', 'deleted', { ids: [name] })
}

export function getGroupTagStats(tagName: string): GroupTagStats {
  const groups = db.prepare(`
    SELECT DISTINCT g.id, g.name
    FROM groups g
    JOIN group_tags gt ON gt.group_id = g.id
    WHERE gt.name = ?
    ORDER BY g.name
  `).all(tagName) as Array<{ id: string; name: string }>

  const coOccurring = db.prepare(`
    SELECT gt2.name, COUNT(DISTINCT gt2.group_id) as count
    FROM group_tags gt1
    JOIN group_tags gt2 ON gt1.group_id = gt2.group_id
    WHERE gt1.name = ? AND gt2.name != ?
    GROUP BY gt2.name
    ORDER BY count DESC
    LIMIT 10
  `).all(tagName, tagName) as Array<{ name: string; count: number }>

  return { usageCount: groups.length, groups, coOccurring }
}

// ---------------------------------------------------------------------------
// Nested tag queries (used by All Tags pane 2 dropdowns)
// ---------------------------------------------------------------------------

export function getResourceTagsForProjectTag(tagName: string): Array<{ projectId: string; projectName: string; resourceTags: Array<{ id: string; name: string }> }> {
  const projects = db.prepare(`
    SELECT DISTINCT p.id, p.name
    FROM projects p
    JOIN project_tags pt ON pt.project_id = p.id
    WHERE pt.name = ?
    ORDER BY p.name
  `).all(tagName) as Array<{ id: string; name: string }>

  return projects.map((project) => {
    const resourceTags = db.prepare(`
      SELECT DISTINCT t.id, t.name
      FROM tags t
      JOIN resource_tags rt ON t.id = rt.tag_id
      JOIN resources r ON rt.resource_id = r.id
      WHERE r.project_id = ?
      ORDER BY t.name
    `).all(project.id) as Array<{ id: string; name: string }>
    return { projectId: project.id, projectName: project.name, resourceTags }
  })
}

export function getTagsForGroupTag(tagName: string): Array<{ groupId: string; groupName: string; resourceTags: Array<{ id: string; name: string }>; projectTags: Array<{ name: string }> }> {
  const groups = db.prepare(`
    SELECT DISTINCT g.id, g.name
    FROM groups g
    JOIN group_tags gt ON gt.group_id = g.id
    WHERE gt.name = ?
    ORDER BY g.name
  `).all(tagName) as Array<{ id: string; name: string }>

  return groups.map((group) => {
    const resourceTags = db.prepare(`
      SELECT DISTINCT t.id, t.name
      FROM tags t
      JOIN resource_tags rt ON t.id = rt.tag_id
      JOIN resources r ON rt.resource_id = r.id
      JOIN projects p ON r.project_id = p.id
      JOIN groups g ON g.name = p.group_name
      WHERE g.id = ?
      ORDER BY t.name
    `).all(group.id) as Array<{ id: string; name: string }>

    const projectTags = db.prepare(`
      SELECT DISTINCT pt.name
      FROM project_tags pt
      JOIN projects p ON pt.project_id = p.id
      JOIN groups g ON g.name = p.group_name
      WHERE g.id = ?
      ORDER BY pt.name
    `).all(group.id) as Array<{ name: string }>

    return { groupId: group.id, groupName: group.name, resourceTags, projectTags }
  })
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export function searchResources(query: string, filters: SearchFilters): Resource[] {
  const conditions: string[] = []
  const params: BindParam[] = []

  const trimmed = query.trim()
  if (trimmed) {
    conditions.push(`r.rowid IN (SELECT rowid FROM resources_fts WHERE resources_fts MATCH ?)`)
    params.push(`${trimmed}*`)
  }

  if (filters.projectId) {
    conditions.push('r.project_id = ?')
    params.push(filters.projectId)
  }

  if (filters.type) {
    conditions.push('r.type = ?')
    params.push(filters.type)
  }

  if (filters.tagIds?.length) {
    const placeholders = filters.tagIds.map(() => '?').join(', ')
    conditions.push(
      `r.id IN (SELECT resource_id FROM resource_tags WHERE tag_id IN (${placeholders}))`,
    )
    params.push(...(filters.tagIds as BindParam[]))
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const sql = `SELECT * FROM resources r ${where} ORDER BY r.name`

  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[]
  return rows.map(resourceWithTags)
}

// ---------------------------------------------------------------------------
// Watch folders
// ---------------------------------------------------------------------------

function rowToWatchFolder(row: Record<string, unknown>): WatchFolder {
  return {
    id: row.id as string,
    path: row.path as string,
    label: row.label as string,
    extensions: JSON.parse(row.extensions as string) as string[],
    blacklist: JSON.parse(row.blacklist as string) as string[],
    depth: row.depth as number,
    enabled: row.enabled === 1,
    folderFileId: (row.folder_file_id as string | null) ?? '',
    extensionTypes: JSON.parse((row.extension_types as string) || '{}') as Record<string, string>,
    defaultType: (row.default_type as string | null) ?? null,
    createdAt: row.created_at as number,
  }
}

function rowToProjectWatchFolder(row: Record<string, unknown>): ProjectWatchFolder {
  return {
    id: row.id as string,
    folderId: row.folder_id as string,
    projectId: row.project_id as string,
    defaultTags: JSON.parse(row.default_tags as string) as string[],
    defaultType: (row.default_type as string | null) ?? null,
    extensionTypes: JSON.parse((row.extension_types as string) || '{}') as Record<string, string>,
    enabled: row.enabled === 1,
    createdAt: row.created_at as number,
  }
}

function rowToWatcherEvent(row: Record<string, unknown>): WatcherEvent {
  return {
    id: row.id as string,
    folderId: row.folder_id as string,
    projectId: row.project_id as string,
    resourceId: (row.resource_id as string | null) ?? null,
    eventType: row.event_type as WatcherEvent['eventType'],
    filePath: row.file_path as string,
    fileName: row.file_name as string,
    notes: (row.notes as string | null) ?? '',
    createdAt: row.created_at as number,
  }
}

export function getAllWatchFolders(): WatchFolder[] {
  return (db.prepare('SELECT * FROM watch_folders ORDER BY created_at ASC').all() as Record<string, unknown>[]).map(
    rowToWatchFolder,
  )
}

export function getWatchFolderById(id: string): WatchFolder | null {
  const row = db.prepare('SELECT * FROM watch_folders WHERE id = ?').get(id) as Record<string, unknown> | undefined
  return row ? rowToWatchFolder(row) : null
}

export interface CreateWatchFolderInput {
  path: string
  label: string
  extensions: string[]
  blacklist: string[]
  depth: number
}

export function createWatchFolder(data: CreateWatchFolderInput): WatchFolder {
  const id = randomUUID()
  const now = Date.now()
  const folderFileId = getFileId(data.path) ?? ''
  db.prepare(
    `INSERT INTO watch_folders (id, path, label, extensions, blacklist, depth, enabled, folder_file_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(id, data.path, data.label, JSON.stringify(data.extensions), JSON.stringify(data.blacklist), data.depth, folderFileId, now)
  const created = getWatchFolderById(id)!
  emitDataChanged('watchFolder', 'created', { records: [created] })
  return created
}

export interface UpdateWatchFolderInput {
  path?: string
  label?: string
  extensions?: string[]
  blacklist?: string[]
  depth?: number
  enabled?: boolean
  extensionTypes?: Record<string, string>
  defaultType?: string | null
}

export function updateWatchFolder(id: string, data: UpdateWatchFolderInput): WatchFolder {
  const fields: string[] = []
  const values: BindParam[] = []
  if (data.path !== undefined) {
    fields.push('path = ?'); values.push(data.path)
    fields.push('folder_file_id = ?'); values.push(getFileId(data.path) ?? '')
  }
  if (data.label !== undefined) { fields.push('label = ?'); values.push(data.label) }
  if (data.extensions !== undefined) { fields.push('extensions = ?'); values.push(JSON.stringify(data.extensions)) }
  if (data.blacklist !== undefined) { fields.push('blacklist = ?'); values.push(JSON.stringify(data.blacklist)) }
  if (data.depth !== undefined) { fields.push('depth = ?'); values.push(data.depth) }
  if (data.enabled !== undefined) { fields.push('enabled = ?'); values.push(data.enabled ? 1 : 0) }
  if (data.extensionTypes !== undefined) { fields.push('extension_types = ?'); values.push(JSON.stringify(data.extensionTypes)) }
  if (data.defaultType !== undefined) { fields.push('default_type = ?'); values.push(data.defaultType ?? null) }
  if (fields.length === 0) return getWatchFolderById(id)!
  values.push(id)
  db.prepare(`UPDATE watch_folders SET ${fields.join(', ')} WHERE id = ?`).run(...values)
  const updated = getWatchFolderById(id)!
  emitDataChanged('watchFolder', 'updated', { records: [updated] })
  return updated
}

export function deleteWatchFolder(id: string): void {
  db.prepare('DELETE FROM watch_folders WHERE id = ?').run(id)
  emitDataChanged('watchFolder', 'deleted', { ids: [id] })
}

// ---------------------------------------------------------------------------
// Project watch folder assignments
// ---------------------------------------------------------------------------

export function getWatchFolderAssignments(folderId: string): ProjectWatchFolder[] {
  return (
    db.prepare('SELECT * FROM project_watch_folders WHERE folder_id = ? ORDER BY created_at ASC').all(folderId) as Record<string, unknown>[]
  ).map(rowToProjectWatchFolder)
}

export function getProjectAssignedFolders(projectId: string): (WatchFolder & { assignment: ProjectWatchFolder })[] {
  const rows = db.prepare(`
    SELECT wf.*, pwf.id as pwf_id, pwf.default_tags, pwf.default_type as pwf_default_type, pwf.extension_types as pwf_extension_types, pwf.classification_context as pwf_classification_context, pwf.enabled as pwf_enabled, pwf.created_at as pwf_created_at
    FROM watch_folders wf
    INNER JOIN project_watch_folders pwf ON pwf.folder_id = wf.id
    WHERE pwf.project_id = ? AND pwf.enabled = 1 AND wf.enabled = 1
  `).all(projectId) as Record<string, unknown>[]

  return rows.map((row) => ({
    ...rowToWatchFolder(row),
    assignment: {
      id: row.pwf_id as string,
      folderId: row.id as string,
      projectId,
      defaultTags: JSON.parse(row.default_tags as string) as string[],
      defaultType: (row.pwf_default_type as string | null) ?? null,
      extensionTypes: JSON.parse((row.pwf_extension_types as string) || '{}') as Record<string, string>,
      enabled: row.pwf_enabled === 1,
      createdAt: row.pwf_created_at as number,
    },
  }))
}

export function assignFolderToProject(folderId: string, projectId: string, defaultTags: string[]): ProjectWatchFolder {
  const id = randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT OR IGNORE INTO project_watch_folders (id, folder_id, project_id, default_tags, enabled, created_at)
     VALUES (?, ?, ?, ?, 1, ?)`,
  ).run(id, folderId, projectId, JSON.stringify(defaultTags), now)
  const row = db.prepare('SELECT * FROM project_watch_folders WHERE folder_id = ? AND project_id = ?').get(folderId, projectId) as Record<string, unknown>
  const assignment = rowToProjectWatchFolder(row)
  emitDataChanged('watchAssignment', 'created', { records: [assignment] })
  return assignment
}

export interface UpdateAssignmentInput {
  defaultTags?: string[]
  defaultType?: string | null
  extensionTypes?: Record<string, string>
  enabled?: boolean
}

export function updateFolderAssignment(id: string, data: UpdateAssignmentInput): void {
  const fields: string[] = []
  const values: BindParam[] = []
  if (data.defaultTags !== undefined) { fields.push('default_tags = ?'); values.push(JSON.stringify(data.defaultTags)) }
  if (data.defaultType !== undefined) { fields.push('default_type = ?'); values.push(data.defaultType ?? null) }
  if (data.extensionTypes !== undefined) { fields.push('extension_types = ?'); values.push(JSON.stringify(data.extensionTypes)) }
  if (data.enabled !== undefined) { fields.push('enabled = ?'); values.push(data.enabled ? 1 : 0) }
  if (fields.length === 0) return
  values.push(id)
  db.prepare(`UPDATE project_watch_folders SET ${fields.join(', ')} WHERE id = ?`).run(...values)
  const row = db.prepare('SELECT * FROM project_watch_folders WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  if (row) emitDataChanged('watchAssignment', 'updated', { records: [rowToProjectWatchFolder(row)] })
}

export function unassignFolderFromProject(folderId: string, projectId: string): void {
  const row = db.prepare('SELECT id FROM project_watch_folders WHERE folder_id = ? AND project_id = ?').get(folderId, projectId) as
    | { id: string }
    | undefined
  db.prepare('DELETE FROM project_watch_folders WHERE folder_id = ? AND project_id = ?').run(folderId, projectId)
  if (row) emitDataChanged('watchAssignment', 'deleted', { ids: [row.id] })
}

// ---------------------------------------------------------------------------
// Watcher events
// ---------------------------------------------------------------------------

export interface InsertWatcherEventInput {
  folderId: string
  projectId: string
  resourceId: string | null
  eventType: WatcherEvent['eventType']
  filePath: string
  fileName: string
  notes?: string
}

export function insertWatcherEvent(data: InsertWatcherEventInput): WatcherEvent {
  const id = randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO watcher_events (id, folder_id, project_id, resource_id, event_type, file_path, file_name, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    data.folderId,
    data.projectId,
    data.resourceId ?? null,
    data.eventType,
    data.filePath,
    data.fileName,
    data.notes ?? '',
    now,
  )
  emitDataChanged('watcherEvent', 'created', { ids: [id] })
  return { id, folderId: data.folderId, projectId: data.projectId, resourceId: data.resourceId ?? null, eventType: data.eventType, filePath: data.filePath, fileName: data.fileName, notes: data.notes ?? '', createdAt: now }
}

export function getUsedTagNamesInProject(projectId: string): string[] {
  return (
    db.prepare(
      `SELECT DISTINCT t.name FROM tags t
       JOIN resource_tags rt ON rt.tag_id = t.id
       JOIN resources r ON r.id = rt.resource_id
       WHERE r.project_id = ?
       ORDER BY t.name LIMIT 60`,
    ).all(projectId) as { name: string }[]
  ).map((r) => r.name)
}

export function getWatcherEvents(opts: { limit?: number; offset?: number } = {}): WatcherEvent[] {
  const limit = opts.limit ?? 100
  const offset = opts.offset ?? 0
  return (
    db.prepare('SELECT * FROM watcher_events ORDER BY created_at DESC LIMIT ? OFFSET ?').all(limit, offset) as Record<string, unknown>[]
  ).map(rowToWatcherEvent)
}

export function getWatcherEventsByFolder(folderId: string, opts: { limit?: number; offset?: number } = {}): WatcherEvent[] {
  const limit = opts.limit ?? 100
  const offset = opts.offset ?? 0
  return (
    db.prepare('SELECT * FROM watcher_events WHERE folder_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?').all(folderId, limit, offset) as Record<string, unknown>[]
  ).map(rowToWatcherEvent)
}

export function getWatcherUnreadCount(since: number): number {
  return (db.prepare('SELECT COUNT(*) as c FROM watcher_events WHERE created_at > ?').get(since) as { c: number }).c
}

// ---------------------------------------------------------------------------
// Global ignore
// ---------------------------------------------------------------------------

export function getGlobalIgnore(): GlobalIgnoreEntry[] {
  return db
    .prepare('SELECT * FROM global_ignore ORDER BY pattern')
    .all() as GlobalIgnoreEntry[]
}

export function addGlobalIgnore(pattern: string): GlobalIgnoreEntry {
  const id = randomUUID()
  db.prepare('INSERT INTO global_ignore (id, pattern) VALUES (?, ?)').run(id, pattern)
  return { id, pattern }
}

export function removeGlobalIgnore(id: string): void {
  db.prepare('DELETE FROM global_ignore WHERE id = ?').run(id)
}

// ---------------------------------------------------------------------------
// Watcher runtime helpers
// ---------------------------------------------------------------------------

export function getResourceByPath(projectId: string, filePath: string): Resource | null {
  const row = db
    .prepare('SELECT * FROM resources WHERE project_id = ? AND content = ?')
    .get(projectId, filePath) as Record<string, unknown> | undefined
  return row ? resourceWithTags(row) : null
}

export function markResourceMissing(resourceId: string, missing: boolean): void {
  db.prepare('UPDATE resources SET is_missing = ?, updated_at = ? WHERE id = ?').run(
    missing ? 1 : 0,
    Date.now(),
    resourceId,
  )
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
}

export function updateResourcePath(resourceId: string, newPath: string): void {
  db.prepare('UPDATE resources SET content = ?, is_missing = 0, updated_at = ? WHERE id = ?').run(
    newPath,
    Date.now(),
    resourceId,
  )
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
}

export function refreshFileSize(resourceId: string, filePath: string): boolean {
  const stats = readFileStats(filePath)
  if (!stats) return false
  const current = db.prepare('SELECT file_size FROM resources WHERE id = ?').get(resourceId) as { file_size: number | null } | undefined
  if (!current || current.file_size === stats.size) return false
  db.prepare('UPDATE resources SET file_size = ?, file_modified_at = ? WHERE id = ?')
    .run(stats.size, stats.modifiedAt, resourceId)
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
  return true
}

export function getFileResourcesNotMissing(): { id: string; content: string; fileId: string }[] {
  const pathTypeIds = getPathOpenFieldTypeIds()
  if (!pathTypeIds.length) return []
  const placeholders = pathTypeIds.map(() => '?').join(', ')
  const rows = db
    .prepare(`SELECT id, content, file_id FROM resources WHERE type IN (${placeholders}) AND is_missing = 0 AND content != ''`)
    .all(...pathTypeIds) as { id: string; content: string; file_id: string }[]
  return rows.map((r) => ({ id: r.id, content: r.content, fileId: r.file_id }))
}

export function setResourceFileId(resourceId: string, fileId: string): void {
  db.prepare('UPDATE resources SET file_id = ? WHERE id = ?').run(fileId, resourceId)
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
}

export function getFileResourcesForBackfill(): { id: string; content: string }[] {
  const pathTypeIds = getPathOpenFieldTypeIds()
  if (!pathTypeIds.length) return []
  const placeholders = pathTypeIds.map(() => '?').join(', ')
  return db
    .prepare(`SELECT id, content FROM resources WHERE type IN (${placeholders}) AND file_id = '' AND content != '' AND is_missing = 0`)
    .all(...pathTypeIds) as { id: string; content: string }[]
}

// ---------------------------------------------------------------------------
// Global path tracker helpers
// ---------------------------------------------------------------------------

export interface StoredPath {
  resourceId: string
  projectId: string
  /** Where in the record this path lives */
  field: 'content' | 'extra' | 'linked_path'
  typeId: string
  /** For extra fields: the namespaced key used in the extra JSON object */
  nsKey?: string
  /** For linked_path field: the key in extra that holds the JSON array */
  linkedPathsKey?: string
  path: string
  kind?: 'file' | 'folder'
  /** Only set for content paths on file-type resources */
  fileId?: string
}

export function getAllStoredPaths(): StoredPath[] {
  const types = getResourceTypes()
  const typeMap = new Map(types.map((t) => [t.id, t]))

  const rows = db
    .prepare('SELECT id, project_id, type, content, extra, file_id FROM resources WHERE is_missing = 0')
    .all() as { id: string; project_id: string; type: string; content: string; extra: string; file_id: string }[]

  const result: StoredPath[] = []

  for (const row of rows) {
    const typeDef = typeMap.get(row.type)
    if (!typeDef) continue

    const extra: Record<string, string> = row.extra ? (JSON.parse(row.extra) as Record<string, string>) : {}

    // Content field with type 'path'
    const contentField = typeDef.fields.find((f) => f.key === 'content' && f.type === 'path')
    if (contentField && row.content) {
      result.push({
        resourceId: row.id,
        projectId: row.project_id,
        field: 'content',
        typeId: row.type,
        path: row.content,
        fileId: row.file_id || undefined,
      })
    }

    // Extra fields with type 'path'
    for (const field of typeDef.fields) {
      if (field.type !== 'path' || field.key === 'content') continue
      const nsKey = `${row.type}__${field.key}`
      const v = extra[nsKey] ?? extra[field.key]
      if (v) {
        result.push({
          resourceId: row.id,
          projectId: row.project_id,
          field: 'extra',
          typeId: row.type,
          nsKey,
          path: v,
        })
      }
    }

    // Linked paths array (stored as JSON under a namespaced or legacy key)
    const linkedPathsKey = `${row.type}__linked_paths`
    const actualLinkedKey = extra[linkedPathsKey] !== undefined
      ? linkedPathsKey
      : extra['linked_paths'] !== undefined ? 'linked_paths' : null
    if (actualLinkedKey) {
      try {
        const linkedPaths = JSON.parse(extra[actualLinkedKey]) as Array<{
          path: string
          kind: 'file' | 'folder'
          missing?: boolean
        }>
        for (const lp of linkedPaths) {
          if (!lp.missing && lp.path) {
            result.push({
              resourceId: row.id,
              projectId: row.project_id,
              field: 'linked_path',
              typeId: row.type,
              linkedPathsKey: actualLinkedKey,
              path: lp.path,
              kind: lp.kind,
            })
          }
        }
      } catch { /* malformed JSON — skip */ }
    }
  }

  return result
}

export function updateResourceContentPath(resourceId: string, newPath: string): void {
  db.prepare('UPDATE resources SET content = ?, is_missing = 0, updated_at = ? WHERE id = ?').run(
    newPath,
    Date.now(),
    resourceId,
  )
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
}

function mutateResourceExtra(
  resourceId: string,
  mutateFn: (extra: Record<string, string>) => Record<string, string> | null,
): void {
  const row = db.prepare('SELECT extra FROM resources WHERE id = ?').get(resourceId) as
    | { extra: string }
    | undefined
  if (!row) return
  const extra = row.extra ? (JSON.parse(row.extra) as Record<string, string>) : {}
  const updated = mutateFn(extra)
  if (updated === null) return
  db.prepare('UPDATE resources SET extra = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(updated),
    Date.now(),
    resourceId,
  )
  // covers updateResourceExtraPath / updateLinkedPath / markLinkedPathMissing
  emitDataChanged('resource', 'updated', { ids: [resourceId] })
}

export function updateResourceExtraPath(resourceId: string, nsKey: string, newPath: string): void {
  mutateResourceExtra(resourceId, (extra) => ({ ...extra, [nsKey]: newPath }))
}

export function updateLinkedPath(
  resourceId: string,
  linkedPathsKey: string,
  oldPath: string,
  newPath: string,
): void {
  mutateResourceExtra(resourceId, (extra) => {
    const raw = extra[linkedPathsKey]
    if (!raw) return null
    const linkedPaths = JSON.parse(raw) as Array<{ path: string; kind: string; missing?: boolean }>
    const updated = linkedPaths.map((lp) =>
      lp.path === oldPath ? { path: newPath, kind: lp.kind } : lp,
    )
    return { ...extra, [linkedPathsKey]: JSON.stringify(updated) }
  })
}

export function markLinkedPathMissing(
  resourceId: string,
  linkedPathsKey: string,
  missingPath: string,
): void {
  mutateResourceExtra(resourceId, (extra) => {
    const raw = extra[linkedPathsKey]
    if (!raw) return null
    const linkedPaths = JSON.parse(raw) as Array<{ path: string; kind: string; missing?: boolean }>
    const updated = linkedPaths.map((lp) =>
      lp.path === missingPath ? { ...lp, missing: true } : lp,
    )
    return { ...extra, [linkedPathsKey]: JSON.stringify(updated) }
  })
}

// ---------------------------------------------------------------------------
// path_file_ids — universal path registration for move/missing tracking
// ---------------------------------------------------------------------------

export interface PathFileIdRecord {
  id: string
  resourceId: string
  path: string
  fileId: string
  fieldRef: string
}

/**
 * Register a file path for a resource field in path_file_ids.
 *
 * field_ref encoding:
 *   "content"                          → resources.content
 *   "[type]__[fieldKey]"               → extra namespaced field
 *   "linked:[type]__linked_paths"      → entry in linked_paths array
 */
export function registerPath(resourceId: string, fieldRef: string, filePath: string): void {
  if (!filePath) return
  const fileId = getFileId(filePath)
  if (!fileId) {
    console.log(`[FileID] registerPath: no file_id for "${filePath}"`)
    return
  }
  db.prepare(`
    INSERT INTO path_file_ids (id, resource_id, path, file_id, field_ref)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(resource_id, path) DO UPDATE SET
      file_id = excluded.file_id,
      field_ref = excluded.field_ref
  `).run(randomUUID(), resourceId, filePath, fileId, fieldRef)
}

export function unregisterPath(resourceId: string, filePath: string): void {
  db.prepare('DELETE FROM path_file_ids WHERE resource_id = ? AND path = ?').run(resourceId, filePath)
}

export function getAllPathFileIds(): { path: string }[] {
  return db.prepare('SELECT path FROM path_file_ids').all() as { path: string }[]
}

export function getPathFileIdsByPath(filePath: string): PathFileIdRecord[] {
  return (
    db.prepare('SELECT * FROM path_file_ids WHERE path = ?').all(filePath) as Array<{
      id: string
      resource_id: string
      path: string
      file_id: string
      field_ref: string
    }>
  ).map((r) => ({
    id: r.id,
    resourceId: r.resource_id,
    path: r.path,
    fileId: r.file_id,
    fieldRef: r.field_ref,
  }))
}

export function movePathFileIdRecord(
  resourceId: string,
  oldPath: string,
  newPath: string,
): void {
  const newFileId = getFileId(newPath) ?? ''
  try {
    db.prepare(
      'UPDATE path_file_ids SET path = ?, file_id = ? WHERE resource_id = ? AND path = ?',
    ).run(newPath, newFileId, resourceId, oldPath)
  } catch {
    // UNIQUE conflict: (resource_id, newPath) already exists — remove the stale old row
    db.prepare('DELETE FROM path_file_ids WHERE resource_id = ? AND path = ?').run(resourceId, oldPath)
  }
}

export function updatePathByFieldRef(
  resourceId: string,
  fieldRef: string,
  oldPath: string,
  newPath: string,
): void {
  if (fieldRef === 'content') {
    updateResourceContentPath(resourceId, newPath)
  } else if (fieldRef.startsWith('linked:')) {
    const linkedPathsKey = fieldRef.slice('linked:'.length)
    updateLinkedPath(resourceId, linkedPathsKey, oldPath, newPath)
  } else {
    // nsKey for an extra path field
    updateResourceExtraPath(resourceId, fieldRef, newPath)
  }
}

export function markPathMissingByFieldRef(
  resourceId: string,
  fieldRef: string,
  currentPath: string,
): void {
  if (fieldRef === 'content') {
    markResourceMissing(resourceId, true)
  } else if (fieldRef.startsWith('linked:')) {
    const linkedPathsKey = fieldRef.slice('linked:'.length)
    markLinkedPathMissing(resourceId, linkedPathsKey, currentPath)
  }
  // extra path fields have no missing state — leave as-is
}

export interface ShellPathLookupResult {
  path: string
  resourceId: string | null
}

/**
 * For each incoming shell path, find whether a resource already tracks it.
 * Priority order per item:
 *   1. resources.file_id = fileId            (primary path, path-open-field types)
 *   2. path_file_ids.file_id = fileId        (any tracked path field)
 *   3. resources.content = path              (fallback by exact path)
 *   4. path_file_ids.path = path             (fallback by path in tracker table)
 */
export function findResourceIdsByShellPaths(
  items: Array<{ path: string; fileId: string | null }>,
): ShellPathLookupResult[] {
  const byResourceFileId = db.prepare<[string], { id: string }>(
    'SELECT id FROM resources WHERE file_id = ? LIMIT 1',
  )
  const byTrackerFileId = db.prepare<[string], { resource_id: string }>(
    'SELECT resource_id FROM path_file_ids WHERE file_id = ? LIMIT 1',
  )
  const byContent = db.prepare<[string], { id: string }>(
    'SELECT id FROM resources WHERE content = ? LIMIT 1',
  )
  const byTrackerPath = db.prepare<[string], { resource_id: string }>(
    'SELECT resource_id FROM path_file_ids WHERE path = ? LIMIT 1',
  )

  return items.map(({ path, fileId }) => {
    if (fileId) {
      const r1 = byResourceFileId.get(fileId)
      if (r1) return { path, resourceId: r1.id }
      const r2 = byTrackerFileId.get(fileId)
      if (r2) return { path, resourceId: r2.resource_id }
    }
    const r3 = byContent.get(path)
    if (r3) return { path, resourceId: r3.id }
    const r4 = byTrackerPath.get(path)
    if (r4) return { path, resourceId: r4.resource_id }
    return { path, resourceId: null }
  })
}

/**
 * Returns or creates a project with groupName = ''.
 * Used so "no group" imports land in an ungrouped project rather than creating
 * a new nameless one every time the feature is invoked.
 */
export function getOrCreateUngroupedProject(name: string, color?: string): { id: string; isNew: boolean } {
  const existing = db.prepare<[string, string], { id: string }>(
    `SELECT id FROM projects WHERE name = ? AND group_name = '' LIMIT 1`,
  ).get(name, '')
  if (existing) return { id: existing.id, isNew: false }
  const project = createProject({ name, color: color ?? '#378ADD', groupName: '' })
  return { id: project.id, isNew: true }
}

// ---------------------------------------------------------------------------
// Resource types
// ---------------------------------------------------------------------------

function rowToResourceType(row: Record<string, unknown>): ResourceTypeDefinition {
  return {
    id: row.id as string,
    name: row.name as string,
    abbreviation: (row.abbreviation as string) || '',
    color: row.color as string,
    description: row.description as string,
    isBuiltin: row.is_builtin === 1,
    sortOrder: row.sort_order as number,
    fields: JSON.parse((row.fields as string) || '[]') as TypeField[],
    copyFieldKey: (row.copy_field_key as string | null) ?? null,
    openFieldKey: (row.open_field_key as string | null) ?? null,
    autoTags: JSON.parse((row.auto_tags as string) || '[]') as string[],
  }
}

export function getResourceTypes(): ResourceTypeDefinition[] {
  return (
    db.prepare('SELECT * FROM resource_types ORDER BY sort_order, name').all() as Record<string, unknown>[]
  ).map(rowToResourceType)
}

export function getResourceTypeById(id: string): ResourceTypeDefinition | null {
  const row = db.prepare('SELECT * FROM resource_types WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined
  return row ? rowToResourceType(row) : null
}

export function createResourceType(data: CreateTypeInput): ResourceTypeDefinition {
  const id = randomUUID()
  const maxRow = db.prepare('SELECT MAX(sort_order) as m FROM resource_types WHERE sort_order < 99').get() as { m: number | null }
  const sortOrder = (maxRow.m ?? 0) + 1
  db.prepare(
    `INSERT INTO resource_types (id, name, abbreviation, color, description, is_builtin, sort_order, fields, copy_field_key, open_field_key, auto_tags)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    data.name,
    (data.abbreviation ?? data.name.slice(0, 4).toUpperCase()),
    data.color ?? '#888780',
    data.description ?? '',
    sortOrder,
    JSON.stringify(data.fields ?? []),
    data.copyFieldKey ?? null,
    data.openFieldKey ?? null,
    JSON.stringify(data.autoTags ?? []),
  )
  const created = getResourceTypeById(id)!
  emitDataChanged('resourceType', 'created', { records: [created] })
  return created
}

export function updateResourceType(id: string, data: UpdateTypeInput): ResourceTypeDefinition {
  const fields: string[] = []
  const values: BindParam[] = []
  if (data.name !== undefined) { fields.push('name = ?'); values.push(data.name) }
  if (data.abbreviation !== undefined) { fields.push('abbreviation = ?'); values.push(data.abbreviation) }
  if (data.color !== undefined) { fields.push('color = ?'); values.push(data.color) }
  if (data.description !== undefined) { fields.push('description = ?'); values.push(data.description) }
  if (data.fields !== undefined) { fields.push('fields = ?'); values.push(JSON.stringify(data.fields)) }
  if ('copyFieldKey' in data) { fields.push('copy_field_key = ?'); values.push(data.copyFieldKey ?? null) }
  if ('openFieldKey' in data) { fields.push('open_field_key = ?'); values.push(data.openFieldKey ?? null) }
  if (data.autoTags !== undefined) { fields.push('auto_tags = ?'); values.push(JSON.stringify(data.autoTags)) }
  if (fields.length === 0) return getResourceTypeById(id)!
  values.push(id)
  db.prepare(`UPDATE resource_types SET ${fields.join(', ')} WHERE id = ?`).run(...values)
  const updated = getResourceTypeById(id)!
  emitDataChanged('resourceType', 'updated', { records: [updated] })
  return updated
}

export function deleteResourceType(id: string): void {
  db.prepare('DELETE FROM resource_types WHERE id = ?').run(id)
  emitDataChanged('resourceType', 'deleted', { ids: [id] })
}

export function reorderTypes(orderedIds: string[]): void {
  reorderEntitiesByIds('resource_types', orderedIds)
  emitDataChanged('resourceType', 'updated', { ids: orderedIds })
}

export function getProjectTypeAutoTags(projectId: string, typeId: string): string[] {
  const row = db
    .prepare('SELECT auto_tags FROM project_type_auto_tags WHERE project_id = ? AND type_id = ?')
    .get(projectId, typeId) as { auto_tags: string } | undefined
  return row ? (JSON.parse(row.auto_tags) as string[]) : []
}

export function setProjectTypeAutoTags(projectId: string, typeId: string, tags: string[]): void {
  if (tags.length === 0) {
    db.prepare('DELETE FROM project_type_auto_tags WHERE project_id = ? AND type_id = ?').run(projectId, typeId)
  } else {
    db.prepare(`
      INSERT INTO project_type_auto_tags (project_id, type_id, auto_tags)
      VALUES (?, ?, ?)
      ON CONFLICT(project_id, type_id) DO UPDATE SET auto_tags = excluded.auto_tags
    `).run(projectId, typeId, JSON.stringify(tags))
  }
  // Per-project auto-tags are an attribute of how the type behaves; ids-only
  // signal (amendment 1: zero silent mutators)
  emitDataChanged('resourceType', 'updated', { ids: [typeId] })
}

export function deleteResourcesByType(typeId: string): void {
  const ids = (
    db.prepare('SELECT id FROM resources WHERE type = ?').all(typeId) as Array<{ id: string }>
  ).map((r) => r.id)
  db.prepare('DELETE FROM resources WHERE type = ?').run(typeId)
  if (ids.length > 0) emitDataChanged('resource', 'deleted', { ids })
}

export function getResourceCountByType(typeId: string): number {
  const row = db.prepare('SELECT COUNT(*) as c FROM resources WHERE type = ?').get(typeId) as { c: number }
  return row.c
}

// ---------------------------------------------------------------------------
// Data export / import
// ---------------------------------------------------------------------------

export interface ExportData {
  version: number
  exportedAt: number
  projects: Record<string, unknown>[]
  resources: Record<string, unknown>[]
  tags: Record<string, unknown>[]
  resourceTags: Record<string, unknown>[]
  globalIgnore: Record<string, unknown>[]
}

export function exportAllData(): ExportData {
  return {
    version: 2,
    exportedAt: Date.now(),
    projects: db.prepare('SELECT * FROM projects').all() as Record<string, unknown>[],
    resources: db.prepare('SELECT * FROM resources').all() as Record<string, unknown>[],
    tags: db.prepare('SELECT * FROM tags').all() as Record<string, unknown>[],
    resourceTags: db.prepare('SELECT * FROM resource_tags').all() as Record<string, unknown>[],
    globalIgnore: db.prepare('SELECT * FROM global_ignore').all() as Record<string, unknown>[],
  }
}

function isWellFormedExport(data: unknown): data is ExportData {
  if (!data || typeof data !== 'object') return false
  const d = data as Record<string, unknown>
  return (['projects', 'resources', 'tags', 'resourceTags', 'globalIgnore'] as const).every(
    (key) => Array.isArray(d[key]),
  )
}

export function importAllData(data: ExportData): void {
  // Validate the payload IS a backup BEFORE the destructive clear runs, so a
  // wrong/partial file (valid JSON that lacks the table arrays) can never wipe
  // the database. The guard lives in the data layer — not only at the IPC
  // boundary — so the destructive op is self-protecting regardless of caller.
  if (!isWellFormedExport(data)) {
    throw new Error('Invalid backup file')
  }
  // Mass replacement is delivered as a full window reload, not as events —
  // suppress so the import's writes don't flood the data bus.
  suppressDataEvents(() => importAllDataInner(data))
}

function importAllDataInner(data: ExportData): void {
  db.transaction(() => {
    db.prepare('DELETE FROM resource_tags').run()
    db.prepare('DELETE FROM resources').run()
    db.prepare('DELETE FROM projects').run()
    db.prepare('DELETE FROM tags').run()
    db.prepare('DELETE FROM global_ignore').run()

    if (data.projects?.length) {
      const stmt = db.prepare(
        `INSERT INTO projects
         (id, name, description, color, archived, root_path,
          watch_enabled, watch_extensions, watch_whitelist, watch_blacklist,
          group_name, is_favourite, sort_order,
          created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const row of data.projects) {
        stmt.run(
          row.id, row.name, row.description, row.color, row.archived,
          row.root_path ?? '', row.watch_enabled ?? 0,
          row.watch_extensions ?? '[]', row.watch_whitelist ?? '[]', row.watch_blacklist ?? '[]',
          row.group_name ?? '', row.is_favourite ?? 0, row.sort_order ?? 0,
          row.created_at, row.updated_at,
        )
      }
    }

    if (data.resources?.length) {
      const stmt = db.prepare(
        `INSERT INTO resources
         (id, project_id, type, name, description, content, extra,
          is_missing, is_favourite, is_pinned, added_via_watcher,
          file_id, sort_order, file_size, file_created_at, file_modified_at,
          internal_filepath, internal_inode_number,
          created_at, updated_at, last_accessed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const row of data.resources) {
        stmt.run(
          row.id, row.project_id, row.type, row.name, row.description,
          row.content, row.extra ?? '{}',
          row.is_missing ?? 0, row.is_favourite ?? 0, row.is_pinned ?? 0, row.added_via_watcher ?? 0,
          row.file_id ?? '', row.sort_order ?? 0,
          row.file_size ?? null, row.file_created_at ?? null, row.file_modified_at ?? null,
          row.internal_filepath ?? '', row.internal_inode_number ?? '',
          row.created_at, row.updated_at, row.last_accessed_at ?? null,
        )
      }
    }

    if (data.tags?.length) {
      const stmt = db.prepare('INSERT INTO tags (id, name) VALUES (?, ?)')
      for (const tag of data.tags) {
        stmt.run(tag.id, tag.name)
      }
    }

    if (data.resourceTags?.length) {
      const stmt = db.prepare('INSERT INTO resource_tags (resource_id, tag_id) VALUES (?, ?)')
      for (const rt of data.resourceTags) {
        stmt.run(rt.resource_id, rt.tag_id)
      }
    }

    if (data.globalIgnore?.length) {
      const stmt = db.prepare('INSERT INTO global_ignore (id, pattern) VALUES (?, ?)')
      for (const gi of data.globalIgnore) {
        stmt.run(gi.id, gi.pattern)
      }
    }
  })()

  db.exec("INSERT INTO resources_fts(resources_fts) VALUES('rebuild')")
}
