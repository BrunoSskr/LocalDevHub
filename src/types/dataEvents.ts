// Shared contract for the app-wide data-change event system.
// Main emits on the internal dataBus (electron/modules/dataBus.ts); the
// broadcaster (electron/modules/dataBroadcaster.ts) coalesces and sends one
// 'data:changed' IPC batch to every window; the renderer router
// (src/utils/dataEvents.ts) patches stores and fires invalidations.
// Design: audit/live-updates-design.md.

export type EntityType =
  | 'resource'
  | 'tag'
  | 'tagCategory'
  | 'projectTag'
  | 'projectTagCategory'
  | 'groupTag'
  | 'groupTagCategory'
  | 'project'
  | 'group'
  | 'resourceType'
  | 'watchFolder'
  | 'watchAssignment'
  | 'watcherEvent'

export type DataOp = 'created' | 'updated' | 'deleted'

export type DataOrigin = 'ipc' | 'watcher' | 'pathTracker' | 'startup'

export interface DataChange {
  entity: EntityType
  op: DataOp
  /** Full records (canonical patch path). Mutually exclusive with bare ids. */
  records?: unknown[]
  /** Ids only (deletes, name-keyed scopes, bulk degradation). For name-keyed
      entities (projectTag/groupTag) these are names. */
  ids?: string[]
  /** Set when a change was degraded from records to ids because it exceeded
      the per-change record cap — receivers must refetch instead of patch. */
  bulk?: boolean
  origin: DataOrigin
}

export interface DataChangedBatch {
  /** Monotonic per app session. A renderer seeing seq !== lastSeq + 1 after
      its baseline treats it as missed data and fully rehydrates. */
  seq: number
  ts: number
  changes: DataChange[]
}

// ── Cascade expansion ─────────────────────────────────────────────────────────
// SQLite FK ON DELETE CASCADE fallout runs no JS, so emit sites can't report
// it (emission rule: functions emit only tables they explicitly write). This
// map is the single renderer-side source of that knowledge: an event for the
// key entity additionally counts as touching the listed entities, for both
// invalidation matching and store cascade actions.
//
// DRIFT GUARD: every ON DELETE CASCADE / SET NULL edge between displayed
// entities in the schema (electron/modules/database.ts, initDatabase) must be
// represented here; electron/modules/cascadeMap.test.ts reads the live
// schema's PRAGMA foreign_key_list and fails if this map and the FKs drift.
// Non-FK entries (counts, embedded names, joined labels) are annotated below.
export const CASCADE_EXPANSION: Partial<Record<EntityType, EntityType[]>> = {
  // FK: resources.project_id, project_tags.project_id,
  //     project_watch_folders.project_id, project_type_auto_tags.project_id
  // non-FK: tag (resource_tags vanish with resources → counts/in-use),
  //         watcherEvent (activity rows join project names)
  project: ['resource', 'projectTag', 'watchAssignment', 'tag', 'watcherEvent'],
  // FK: group_tags.group_id (projects.group_name rewrite is emitted
  //     explicitly by renameGroup/deleteGroup)
  group: ['groupTag'],
  // non-FK: resource_tags rows ride on resources → tag counts / tags-in-use
  resource: ['tag'],
  // non-FK: tag renames/deletes must be reflected in the tags[] arrays
  //         embedded in cached Resource records (resourceStore patch)
  tag: ['resource'],
  // FK: tags.category_id ON DELETE SET NULL — deleting a category silently
  //     un-categorizes its tags
  tagCategory: ['tag'],
  // FK: project_tag_category_map.category_id / group_tag_category_map
  //     .category_id ON DELETE CASCADE — deleting a category drops its
  //     tag→category assignments
  projectTagCategory: ['projectTag'],
  groupTagCategory: ['groupTag'],
  // FK: project_watch_folders.folder_id
  watchFolder: ['watchAssignment'],
}

/** Entities affected by a change = the entity itself + its cascade expansion. */
export function expandEntities(entities: Iterable<EntityType>): Set<EntityType> {
  const out = new Set<EntityType>()
  for (const e of entities) {
    out.add(e)
    for (const c of CASCADE_EXPANSION[e] ?? []) out.add(c)
  }
  return out
}

// ── Table → entity mapping ────────────────────────────────────────────────────
// Used by the cascade drift-guard test to translate schema FK edges into
// entity terms. Tables that are never displayed map to null (no entity).
export const TABLE_TO_ENTITY: Record<string, EntityType | null> = {
  projects: 'project',
  groups: 'group',
  resources: 'resource',
  tags: 'tag',
  resource_tags: null, // join table; its disappearance is the tag↔resource cascade
  tag_categories: 'tagCategory',
  project_tags: 'projectTag',
  project_tag_categories: 'projectTagCategory',
  project_tag_category_map: null, // join table under projectTag/Category signals
  group_tags: 'groupTag',
  group_tag_categories: 'groupTagCategory',
  group_tag_category_map: null,
  resource_types: 'resourceType',
  watch_folders: 'watchFolder',
  project_watch_folders: 'watchAssignment',
  watcher_events: 'watcherEvent',
  project_type_auto_tags: null, // attribute data; signalled as resourceType updated
  global_ignore: null, // settings-page-only (backlogged)
  path_file_ids: null, // never displayed
}
