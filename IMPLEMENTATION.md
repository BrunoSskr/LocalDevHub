# Implementation Reference

Read this file before implementing any new feature. It documents all standardized patterns and conventions used throughout the app. If you introduce a new reusable pattern, add it here.

---

## 1. Tab/Enter Autocomplete Standard

Every input with an autocomplete dropdown must follow this interaction model:

- **Tab** → cycle forward through suggestions (wraps around)
- **Shift+Tab** → cycle backward through suggestions (wraps around)
- **ArrowDown** → move to next suggestion (same as Tab)
- **ArrowUp** → move to previous suggestion (same as Shift+Tab)
- **Enter after Tab/Arrow** → confirm the highlighted suggestion
- **Enter without Tab/Arrow** → confirm raw typed text as-is (no autocomplete applied)
- **Escape** → close dropdown, keep typed text
- **Mouse click on suggestion** → confirm immediately
- **Blur (focus leaves input)** → if uncommitted text is in the input, lock it in as a plain text chip; hide the dropdown regardless

Autocomplete navigation supports Tab/Shift+Tab and ArrowDown/ArrowUp. Always `preventDefault` on arrow keys when the dropdown is open to prevent cursor movement and event leakage. Do not intercept arrow keys when the dropdown is closed.

Used in: sidebar search, TagInput, project group field, project labels field.

Reference component: [src/components/common/TagInput.tsx](src/components/common/TagInput.tsx)

---

## 2. Color Selection Standard

Anywhere a color can be chosen:

- Show the predefined palette (10 swatches)
- Always include a "Custom" option that opens the ColorPickerPanel
- The ColorPickerPanel supports HEX input, RGB inputs, and a visual picker
- Clicking outside the ColorPickerPanel cancels the selection
- Save and Cancel buttons are inside the panel

Predefined palette colors (in order):

```ts
export const PROJECT_COLORS = [
  '#378ADD', // blue (File type)
  '#1D9E75', // teal (Link type)
  '#EF9F27', // amber (Credential type)
  '#7F77DD', // purple (Note type)
  '#D85A30', // coral
  '#E24B4A', // red
  '#639922', // green
  '#D4537E', // pink
  '#888780', // gray
  '#085041', // dark teal
]
```

Reference component: [src/components/common/ProjectColorPicker.tsx](src/components/common/ProjectColorPicker.tsx)

---

## 3. Click Outside to Cancel Standard

All modals, popups, floating panels, and overlays must close and cancel changes when the user clicks outside.

Pattern:

```tsx
<div className="modal-backdrop" onClick={onCancel} />
<div className="modal-content" onClick={e => e.stopPropagation()}>
  {/* content */}
</div>
```

The backdrop sits behind the content (lower z-index). Content calls `stopPropagation`. Clicking the backdrop triggers cancel; clicking the content does not.

Applied to: ResourceForm, ProjectForm, TypeEditor, ColorPickerPanel, ConfirmDialog.

---

## 4. Right Info Panel Standard

The right panel shows information about the currently selected state. Exactly one of these is shown at a time, never two simultaneously:

- **Resource selected** → `MetadataPanel` — all resource fields, inline-editable
- **Project header clicked (no resource selected)** → `ProjectInfoPanel` — project fields, watcher config
- **2+ resources multi-selected (no single resource selected, no project info panel)** → `MultiSelectTagPanel` — bulk tag operations
- **Nothing selected** → panel hidden entirely

`AppLayout` determines which panel to show:

```tsx
const showProjectInfo = activeProjectId !== null && selectedResourceId === null && projectInfoPanelOpen
const showMultiSelectPanel = activeMultiSelectIds.length > 0 && selectedResourceId === null && !showProjectInfo
const showRightPanel = selectedResourceId !== null || showProjectInfo || showMultiSelectPanel
```

**MetadataPanel** shows: name, type, description, tags, type-specific fields, linked paths (where applicable), created date, last accessed date.

**ProjectInfoPanel** shows: name, color, group, labels, description, resource stats, watcher paths.

**MultiSelectTagPanel** shows: count of selected resources, tag operations (add/remove tags across all selected).

All fields in MetadataPanel must be inline-editable (click to edit, save on blur). Escape reverts to the last saved value. No explicit Save button — auto-save on blur.

Reference: [src/components/layout/MetadataPanel.tsx](src/components/layout/MetadataPanel.tsx), [src/components/layout/ProjectInfoPanel.tsx](src/components/layout/ProjectInfoPanel.tsx), [src/components/layout/MultiSelectTagPanel.tsx](src/components/layout/MultiSelectTagPanel.tsx)

---

## 5. Double-Click to Open Standard

Double-clicking any resource item triggers the primary open action:

- File → `api.openPath(content)`
- Link → `api.openExternal(content)`
- Credential, Note, and types with no path/url → open metadata panel
- Custom types with a `path` field → `api.openPath(fieldValue)`
- Custom types with a `url` field → `api.openExternal(fieldValue)`

Single click = select + show metadata panel.
Double click = open + select + show metadata panel.

Applied everywhere resource items are listed.

---

## 6. Inline Rename Standard

Inline rename is available on projects and groups in the sidebar, on the project header in ProjectPage, and on type rows in the Types page.

Triggers:

- Slow double-click (300–800ms between clicks) on a selected item
- F2 key when item is selected (Types page)
- "Rename" option in right-click context menu

Behaviour:

- Name text becomes a focused input with text fully selected
- Enter or click outside → confirm and save
- Escape → revert to original name

For newly created items (quick-create via right-click):

- Inline rename activates immediately on creation
- Escape on a newly created item → delete the item entirely

**ProjectPage header rename:** single click on the project header toggles the ProjectInfoPanel; slow double-click (300–800ms) activates inline rename of the project name in place.

---

## 7. Drag and Drop Zones

Two distinct drag types must never be confused:

- **External file drag** (from Windows Explorer): `event.dataTransfer.types` includes `'Files'`
- **Internal project drag** (sidebar project reordering): set `dataTransfer.setData('application/devhub-project', projectId)`

Always check drag type before handling a drop.

Drop targets and their actions:

| Target | Action |
|---|---|
| Project view empty space | Create file resources (`added_via_watcher=1`) |
| Note resource card | Add to `linked_paths`, no new resources created |
| Sidebar project item | Create file resources in that project |
| Sidebar note favourite | Add to that note's `linked_paths` |
| Sidebar group header | Reassign project to that group (internal drag only) |
| Home page favourited project card | Create file resources in that project |

Visual feedback rules:

- Valid external file drop target: solid border in project/type color + drop message
- Valid internal project drop target: dashed border + "Drop to assign" label
- Invalid drop target: `dropEffect = 'none'` (forbidden cursor), no highlight
- Always handle `dragend` on `document` level to clean up all drag state

---

## 8. Needs Attention Queue Rules

A resource appears in the needs attention queue when:

- `added_via_watcher = 1` (file was auto-created by the watcher and not yet reviewed)
- OR `is_missing = 1` (file was previously tracked but can no longer be found)

The rule in `Home.tsx`:

```tsx
.filter((r) => r.addedViaWatcher || r.isMissing)
```

The queue is grouped by project, sorted newest-first within each project.

Actions available via the QuickEntry popup (shown when a file is first detected by the watcher):

- **Save** → updates name, description, type, tags; clears `added_via_watcher`
- **Skip (Remind me later)** → hides popup; resource stays in attention queue
- **Ignore** → deletes the resource record entirely (file on disk is untouched)

The popup queue is managed in `electron/modules/popup.ts`: one popup at a time, subsequent items queued and shown in sequence.

---

## 9. IPC Architecture

- The renderer never accesses SQLite or the file system directly
- All OS operations go through `window.electronAPI` (defined in `electron/preload.ts`)
- IPC channel naming convention: `domain:action` (e.g. `resources:create`, `tags:getAll`)
- All handlers are registered in `electron/modules/ipc/` — one file per domain

Adding a new IPC channel requires three changes:

1. Handler in `electron/modules/ipc/<domain>.ts`
2. Entry in `electron/preload.ts`
3. Type declaration in `src/types/electron.d.ts`

### Complete channel inventory

**Projects** (`electron/modules/ipc/projects.ts`):

| Channel | Direction | Description |
|---|---|---|
| `projects:getAll` | invoke | Returns all projects sorted by name |
| `projects:getById` | invoke | Returns single project or null |
| `projects:create` | invoke | Creates project, auto-creates group record if groupName set |
| `projects:update` | invoke | Partial update |
| `projects:delete` | invoke | Cascade-deletes resources |
| `projects:getGroupNames` | invoke | List of group name strings |
| `projects:getAllProjectTagNames` | invoke | All distinct label names |
| `projects:setTags` | invoke | Replace all labels for a project |
| `projects:getGroups` | invoke | `GroupRecord[]` ordered by sort_order |
| `projects:createGroup` | invoke | Creates group record |
| `projects:renameGroup` | invoke | Renames group + updates all projects' group_name |
| `projects:deleteGroup` | invoke | Deletes group record + clears group_name on projects |
| `projects:reorderGroups` | invoke | Sets sort_order on group records |
| `projects:reorderInGroup` | invoke | Sets sort_order for an ordered list of project IDs |
| `projects:toggleFavourite` | invoke | Toggles is_favourite, returns updated project |
| `projects:getFavourites` | invoke | All projects where is_favourite = 1 |
| `groups:getTags` | invoke | Tags for a group by ID |
| `groups:setTags` | invoke | Replace all tags for a group |
| `groups:getAllTagNames` | invoke | All distinct group tag names |

**Resources** (`electron/modules/ipc/resources.ts`):

| Channel | Direction | Description |
|---|---|---|
| `resources:getByProject` | invoke | All resources for a project, ordered by sort_order |
| `resources:getById` | invoke | Single resource with tags |
| `resources:create` | invoke | Creates resource + registers paths in pathTracker |
| `resources:update` | invoke | Partial update + re-registers paths |
| `resources:delete` | invoke | Cascade-deletes resource_tags, path_file_ids |
| `resources:touch` | invoke | Updates last_accessed_at |
| `resources:togglePin` | invoke | Toggles is_pinned |
| `resources:toggleFavourite` | invoke | Toggles is_favourite |
| `resources:getFavouritesByProject` | invoke | Favourited resources for a project |
| `resources:reorder` | invoke | Sets sort_order per type group |
| `resources:getByGroup` | invoke | All resources for projects in a group |
| `resources:getAttentionByGroup` | invoke | Attention items for projects in a group |
| `resources:getRecentByGroup` | invoke | Recently accessed resources in a group |

**Tags** (`electron/modules/ipc/tags.ts`):

| Channel | Direction | Description |
|---|---|---|
| `tags:getAll` | invoke | All tags sorted by name |
| `tags:getAllWithCounts` | invoke | `TagWithCount[]` sorted by usage count |
| `tags:setForResource` | invoke | Replace tags for a resource (upserts tag names) |
| `tags:getSuggested` | invoke | Top-5 tags by frequency for project/extension/type |
| `tags:rename` | invoke | Renames tag across all resources |
| `tags:delete` | invoke | Deletes tag and its resource_tags associations |

**Types** (`electron/modules/ipc/types.ts`):

| Channel | Direction | Description |
|---|---|---|
| `resourceTypes:getAll` | invoke | All types ordered by sort_order |
| `resourceTypes:getById` | invoke | Single type or null |
| `resourceTypes:create` | invoke | Creates custom type (sort_order < 99 enforced) |
| `resourceTypes:update` | invoke | Partial update |
| `resourceTypes:delete` | invoke | Deletes type record |
| `resourceTypes:deleteByType` | invoke | Bulk-deletes all resources of a type |
| `resourceTypes:getCount` | invoke | Count of resources for a type |
| `resourceTypes:reorder` | invoke | Sets sort_order on type records |

**Search** (`electron/modules/ipc/search.ts`):

| Channel | Direction | Description |
|---|---|---|
| `search:query` | invoke | FTS5 + filter query returning `Resource[]` |

**Watcher** (`electron/modules/ipc/watcher.ts`):

| Channel | Direction | Description |
|---|---|---|
| `watcher:getConfig` | invoke | `WatcherConfig` for a project |
| `watcher:updateConfig` | invoke | Save watcher config, persisted in projects table |
| `watcher:getGlobalIgnore` | invoke | `GlobalIgnoreEntry[]` |
| `watcher:addGlobalIgnore` | invoke | Adds ignore pattern |
| `watcher:removeGlobalIgnore` | invoke | Removes ignore pattern |
| `watcher:restartProject` | invoke | Restarts chokidar for a single project |

**Settings** (`electron/modules/ipc/settings.ts`):

| Channel | Direction | Description |
|---|---|---|
| `settings:exportData` | invoke | Shows save dialog, writes JSON backup |
| `settings:importData` | invoke | Replaces all data from JSON string |
| `settings:updateHotkey` | invoke | Re-registers global shortcut + writes `devhub-settings.json` |

**Shell / dialog / clipboard** (registered in `electron/main.ts`):

| Channel | Direction | Description |
|---|---|---|
| `shell:openPath` | invoke | Opens path with default app; checks existence first |
| `shell:showInFolder` | invoke | Reveals path in Explorer |
| `shell:openExternal` | invoke | Opens URL in browser |
| `dialog:selectFolder` | invoke | Native folder picker → path or null |
| `dialog:selectFile` | invoke | Native file picker → path or null |
| `clipboard:write` | invoke | Writes text to clipboard |

**Window controls** (registered in `electron/main.ts`):

| Channel | Direction | Description |
|---|---|---|
| `window:minimize` | send | Minimizes main window |
| `window:maximize` | send | Toggles maximize / unmaximize |
| `window:close` | send | Hides window to tray |
| `window:maximized` | main→renderer | Emitted when window is maximized |
| `window:unmaximized` | main→renderer | Emitted when window is unmaximized |

**Context menus** (`electron/modules/contextmenu.ts`):

| Channel | Direction | Description |
|---|---|---|
| `contextmenu:show` | send (renderer→main) | Payload includes `type` plus context-specific fields |
| `contextmenu:action` | send (main→renderer) | Action string + optional id + extra fields |

**Watcher / path events** (main→renderer):

| Channel | Payload | Description |
|---|---|---|
| `watcher:fileAdded` | `{ projectId, resourceId, filePath, fileName, extension }` | New file detected |
| `watcher:fileMissing` | `{ projectId, resourceId, filePath }` | File missing after watcher unlink |
| `watcher:fileMoved` | `{ projectId, resourceId, newPath }` | File renamed / moved |
| `watcher:startupCheckDone` | — | Startup file check complete |
| `paths:updated` | `{ resourceId }` | PathTracker updated a path record |

**Popup / QuickEntry** (between popup window and main):

| Channel | Direction | Description |
|---|---|---|
| `popup:data` | main→renderer | Send `QuickEntryData` to popup window |
| `popup:save` | invoke | Save name/desc/type/tags; clears `added_via_watcher` if type != unassigned |
| `popup:skip` | invoke | Remind later; resource stays in attention queue |
| `popup:ignore` | invoke | Delete resource record entirely |
| `popup:resourceProcessed` | main→renderer (main window) | Notifies main window to refresh |

**Overlay**:

| Channel | Direction | Description |
|---|---|---|
| `overlay:hide` | send (renderer→main) | Hides overlay window |

---

## 10. Database Migrations

Schema changes use `PRAGMA user_version` for migration tracking.

Pattern:

```ts
function runMigrations(db: Database) {
  const version = db.pragma('user_version', { simple: true }) as number
  if (version < N) {
    db.exec(`ALTER TABLE ...`)
    db.pragma(`user_version = N`)
  }
}
```

**Base schema** (created by `createInitialSchema`, no version tracking):

- `projects`: id, name, description, color, archived, created_at, updated_at
- `resources`: id, project_id, type, name, description, content, extra, is_missing, is_favourite, created_at, updated_at, last_accessed_at
- `tags`: id, name (UNIQUE)
- `resource_tags`: resource_id, tag_id (composite PK)
- `resources_fts` virtual FTS5 table on (name, description, content) + auto-sync triggers

**Complete migration history:**

| Version | Changes |
|---|---|
| v2 | Watcher columns on projects (`watch_enabled`, `watch_extensions`, `watch_whitelist`, `watch_blacklist`); `added_via_watcher` on resources; `global_ignore` table seeded with defaults |
| v3 | `root_path` on projects |
| v4 | `is_pinned` on resources |
| v5 | `group_name` on projects; `project_tags` table (id, project_id, name) for project labels |
| v6 | `resource_types` table; seeded with 4 built-in types: file (path), link (url), credential (textarea), note (textarea) |
| v7 | `abbreviation` on resource_types; set FILE/LINK/CRED/NOTE for builtins; inserted `unassigned` type (id=`'unassigned'`, sort_order=99) |
| v8 | `copy_field_key` on resource_types; set `'content'` for all 4 builtins |
| v9 | `file_id` on resources (NTFS file ID for move tracking) |
| v10 | `path_file_ids` table for universal path tracking; indexes on path and resource_id |
| v11 | `groups` table (id, name UNIQUE, created_at); backfilled from distinct `group_name` values on projects |
| v12 | `open_field_key` on resource_types |
| v13 | `is_favourite` on projects |
| v14 | `sort_order` on resources (within project+type) and on groups; initial values assigned from existing order |
| v15 | Set `deletable: true` on all fields of builtin types (was previously `false`) |
| v16 | Set `open_field_key = 'content'` for file and link types; add `hidden: true` to credential content field; add `renderMarkdown: true` to note content field; add `linked_paths` field (type `linked_files`) to both note and credential |
| v17 | `sort_order` on projects; initial values assigned alphabetically within each group; `getProjects` now orders by `sort_order ASC, name ASC` |
| v18 | `group_tags` table (id, group_id → groups(id) ON DELETE CASCADE, name); index on group_id; enables per-group tag labels |
| v19 | `tag_categories` table (id, name UNIQUE, created_at); `category_id` FK on `tags` referencing `tag_categories(id) ON DELETE SET NULL` |
| v20 | `auto_tags` JSON column on `resource_types` (default `'[]'`) — list of tag names auto-applied on resource creation |
| v21 | `file_size`, `file_created_at`, `file_modified_at` columns on `resources`; adds `.tmp`, `.temp`, `~` to global_ignore defaults |

**Current schema version: 21**

Always increment the version. Never modify existing migration blocks.

---

## 11. Modal Stack

Multiple modal windows can stack on top of each other (e.g. TypeEditor → ColorPickerPanel). Only the topmost modal should respond to outside clicks.

**Rule:** Never close a parent modal when a child modal is open. Clicking outside the topmost modal closes only that modal and returns focus to the one beneath it.

**Implementation:** `uiStore` tracks a `modalStack: string[]`. Each modal has a unique string ID.

```ts
// uiStore API
pushModal(id: string): void   // called on mount (useEffect)
popModal(): void               // called on unmount or explicit close
isTopModal(id: string): boolean // returns true only if id is at top of stack
```

Each modal calls `pushModal` on mount and `popModal` on close/unmount. The backdrop's click handler checks `isTopModal` before closing:

```tsx
function handleBackdropClick() {
  if (isTopModal(MODAL_ID)) onClose()
}
```

Use a `poppedRef = useRef(false)` guard inside modals that have both a cleanup `useEffect` and an explicit close handler, to ensure `popModal` is called exactly once.

`AppLayout` calls `clearAllModals()` whenever `activePage` changes, to clean up any stuck modal stack state after navigation.

Applied to: TypeEditor (`'type-editor'`), ColorPickerPanel (`'color-picker'`).

---

## 12. Unassigned Resource Type

`'unassigned'` is a built-in type (id = `'unassigned'`, abbreviation = `'?'`, color = `#888780`, `is_builtin = 1`, sort_order = 99, no fields).

**When it is used:** All drag-and-drop file drops (to project view or sidebar project item) create resources with `type: 'unassigned'`. No extension-based type detection is performed.

**Display rules:**

- Shown at the bottom of the project resource list, after all other type groups
- Group header uses a dashed left border (`4px dashed`) instead of solid
- Group header and cards use 0.8–0.85 opacity to appear visually muted
- Abbreviation badge shows `?`

**Interaction restrictions (unassigned resources only):**

| Interaction | Behaviour |
|---|---|
| Double-click | No-op (does not open) |
| Pin / Favourite buttons | Hidden |
| Reveal in Explorer | Disabled |
| Context menu | Only "Edit (assign type)" and "Delete" |
| Tag pills | Hidden on card |

**Editing:** The ResourceForm never lists `'unassigned'` as a selectable type in the type dropdown. Opening Edit on an unassigned resource prompts the user to assign a real type. Saving with a real type converts the resource out of unassigned.

**Sort order:** The `createResourceType` function uses `MAX(sort_order) WHERE sort_order < 99` so new custom types never receive sort_order ≥ 99, keeping unassigned permanently last.

**SortableJS exclusion:** The unassigned group is rendered outside the SortableJS container in ProjectPage — only reorderable type groups (sort_order < 99) are wrapped in the sortable div.

---

## 13. Context Menus

All context menus must use Electron native `Menu.buildFromTemplate` + `Menu.popup`. Never implement context menus as HTML `<div>` dropdowns. Native menus automatically handle screen edge positioning, z-index, and OS-level dismiss behaviour.

**IPC flow:**

1. Renderer calls `api.showContextMenu(payload)` → sends `contextmenu:show` to main
2. Main builds and pops the native menu (`electron/modules/contextmenu.ts`)
3. Menu item click → main sends `contextmenu:action` back to renderer
4. AppLayout's `onContextMenuAction` handler dispatches to the correct store/component

**All menu types and their payload fields:**

| `type` | Payload fields | Build function |
|---|---|---|
| `resource` | `id`, `copyFieldKey?`, `copyFieldLabel?` | `buildResourceMenu` |
| `project` | `id` | `buildProjectMenu` |
| `sidebar-project` | `id` | `buildSidebarProjectMenu` |
| `sidebar-list-empty` | — | `buildSidebarListEmptyMenu` |
| `project-view-empty` | `projectId`, `typeIds` (JSON array string) | `buildProjectViewEmptyMenu` |
| `type-group` | `typeId`, `typeName`, `projectId`, `typeIds` | `buildTypeGroupMenu` |
| `group-view-empty` | — | `buildGroupViewEmptyMenu` |
| `group-header` | `groupKey`, `groupName` | `buildGroupHeaderMenu` |
| `group-project` | `id` | `buildGroupProjectMenu` |
| `linked-path` | `path`, `kind` (`'file'`\|`'folder'`) | `buildLinkedPathMenu` |
| `url-field` | `url` | `buildUrlFieldMenu` |
| `tag-row` | `id` (tag id) | `buildTagRowMenu` |
| `tag-page-empty` | — | `buildTagPageEmptyMenu` |
| `tag-category-header` | `id` (category id), `name` | `buildTagCategoryHeaderMenu` |

**All `contextmenu:action` values dispatched to AppLayout:**

| Action | Payload | Handled by |
|---|---|---|
| `open` | `id` | Select resource |
| `edit` | `id` | `setEditingResource(id)` |
| `resourceUpdated` | `id` | Reload resource from DB via `patchResource` |
| `deleted` | `id` | `removeFromStore` + deselect |
| `editProject` | `id` | `setEditingProject(id)` |
| `projectDeleted` | `id` | `removeFromStore` + navigate home |
| `confirmDelete` | `id`, `extra.name` | Show ConfirmDialog (resource) |
| `confirmDeleteProject` | `id`, `extra.name` | Show ConfirmDialog (project) |
| `type-group:edit-type` | `id` | `setEditingType(id)` |
| `project-view:expand-all` | `id` (projectId) | `expandAllTypeGroups(id)` |
| `project-view:collapse-all` | `id`, `extra.typeIds` | `collapseAllTypeGroups(id, typeIds)` |
| `project-view:create-resource` | `id` (projectId) | `setPendingProjectViewCmd({ action: 'create-resource' })` |
| `type-group:create` | `id`, `extra.typeId` | `setPendingProjectViewCmd({ action: 'create-resource', typeId })` |
| `sidebar-project:rename` | `id` | `setPendingSidebarProjectCmd({ action: 'rename', id })` |
| `sidebar-list:new-project` | — | `setPendingSidebarListCmd({ action: 'new-project' })` |
| `sidebar-list:expand-all` | — | `setPendingSidebarListCmd({ action: 'expand-all' })` |
| `sidebar-list:collapse-all` | — | `setPendingSidebarListCmd({ action: 'collapse-all' })` |
| `group-view:new-group` | — | `setPendingGroupViewCmd({ action: 'new-group' })` |
| `group-view:new-project` | — | `setPendingGroupViewCmd({ action: 'new-project' })` |
| `group-view:expand-all` | — | `setPendingGroupViewCmd({ action: 'expand-all' })` |
| `group-view:collapse-all` | — | `setPendingGroupViewCmd({ action: 'collapse-all' })` |
| `group-header:new-project` | `id` (groupKey), `extra.groupName` | `setPendingGroupViewCmd({ action: 'new-project-in-group', ... })` |
| `group-header:rename` | `id`, `extra.groupName` | `setPendingGroupViewCmd({ action: 'rename-group', ... })` |
| `group-header:delete` | `id`, `extra.groupName` | `setPendingGroupViewCmd({ action: 'delete-group', ... })` |
| `group-project:rename` | `id` | `setPendingGroupViewCmd({ action: 'rename-project', id })` |
| `project:toggleFavourite` | `id` | Reload project via `getProjectById` + `patchProject` |
| `linked-path:copy` | `extra.path` | `showCopyNotification('Path copied: ...')` |
| `copy-notification` | `extra.text`, `extra.kind?` | `showCopyNotification(text, kind)` |
| `open-error` | `extra.message` | `showErrorNotification(message)` |
| `all-tags:rename-tag` | `id` (tag id) | Handled locally in `AllTags.tsx` — sets `renaming` state |
| `all-tags:delete-tag` | `id` (tag id) | Handled locally in `AllTags.tsx` — sets `deleteTarget` state |
| `all-tags:move-tag` | `id` (tag id), `extra.categoryId` | Handled locally in `AllTags.tsx` — calls `api.updateTag` + reload |
| `all-tags:rename-category` | `id` (category id) | Handled locally in `AllTags.tsx` — sets `renamingCategoryId` state |
| `all-tags:delete-category` | `id` (category id) | Handled locally in `AllTags.tsx` — sets `deletingCategory` state |
| `all-tags:new-category` | — | Handled locally in `AllTags.tsx` — calls `createNewCategory()` |

> **Note:** `all-tags:*` actions are **not** handled in `AppLayout`. The `AllTags` page installs its own `api.onContextMenuAction` listener (`ipcRenderer.on`, supports multiple listeners). Local listeners handle actions that need component-local state unavailable in AppLayout.

**Adding a new context menu type** requires:

1. A new `type` union member in `showContextMenu` (in `electron.d.ts` and `preload.ts`)
2. A `case` in the `contextmenu:show` switch in `contextmenu.ts`
3. A `buildXxxMenu` function in `contextmenu.ts`
4. One or more `case` blocks in AppLayout's `onContextMenuAction` switch
5. Possibly a new `pendingXxxCmd` field in `uiStore` if the action targets local component state

**Event bubbling for empty-space menus:** Place `onContextMenu` on the scroll container (not individual items). Resource cards and group headers call `e.stopPropagation()` so they intercept their own menus without triggering the background menu. Do NOT use `e.target === e.currentTarget` as a guard — that fails when clicking on child padding/gaps between items.

---

## 14. Global Path Tracking

Path tracking is handled by `pathTracker.ts` which watches all parent directories of all registered file paths globally. This is **separate from the project file watcher** — it runs for every project regardless of whether the watcher is enabled.

### path_file_ids table

Every file path stored anywhere in the app is registered in this table (migration v10):

```sql
CREATE TABLE path_file_ids (
  id          TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  file_id     TEXT NOT NULL,   -- NTFS file ID from fsutil
  field_ref   TEXT NOT NULL,   -- where in the record this path lives
  UNIQUE(resource_id, path)
);
```

**`field_ref` encoding:**

| field_ref | Meaning |
| --- | --- |
| `"content"` | `resources.content` (e.g. File type path field) |
| `"mytype__fieldkey"` | `extra["mytype__fieldkey"]` — a namespaced extra path field |
| `"linked:note__linked_paths"` | An entry in the `extra["note__linked_paths"]` JSON array |

### registerPath convention

Any time a file path is written to the database, call `registerPath` so the path tracker can find and recover it:

```ts
import { registerPath } from './database'

registerPath(resourceId, fieldRef, filePath)
// e.g.
registerPath(id, 'content', '/path/to/file.py')
registerPath(id, 'mytype__myfield', '/path/to/asset.png')
registerPath(id, 'linked:note__linked_paths', '/path/to/doc.pdf')
```

`registerPath` fetches the NTFS file ID with `fsutil` and upserts a row into `path_file_ids`. If `fsutil` returns nothing (path doesn't exist yet), registration is silently skipped.

`pathTrackerService.addPath(resourceId, fieldRef, filePath)` is the higher-level API used in IPC handlers — it calls `registerPath` AND adds the parent directory to the chokidar watcher. `pathTrackerService.removePath(resourceId, filePath)` does the reverse.

### extractPathsFromResource

`electron/modules/pathTracker.ts` exports `extractPathsFromResource(content, extra, typeDef)` → `ResourcePathEntry[]`. It collects all path fields (type `'path'`) and linked_paths entries from a resource's data. Called by the `resources:create` and `resources:update` IPC handlers after persisting to DB.

### fsutil output sanitization

`findFileByFileId` uses `sanitizeFsutilOutput` (internal to `fileId.ts`) to extract the correct path from potentially noisy `fsutil file queryfilenamebyid` output:

```ts
function sanitizeFsutilOutput(raw: string): string | null {
  const matches = raw.match(/[A-Za-z]:\\[^\n\r"]+/g)
  if (!matches || matches.length === 0) return null
  return matches[matches.length - 1].trim()
}
```

This handles output like `"C:\A link name \\?\C:\actual\path.txt"` by returning the LAST drive-letter path in the string.

### Startup

`pathTrackerService.init()` is called via `setImmediate` in `main.ts` after `initDatabase`. It reads all paths from `path_file_ids`, builds directory reference counts, and starts a single chokidar watcher (`depth: 0`). The `backfillFileIds` function also backfills `path_file_ids` for any stored path not yet registered.

### Event behaviour

**Unlink / unlinkDir:**

1. Queries `path_file_ids WHERE path = filePath`
2. For each matching record, attempts NTFS recovery via `findFileByFileId(record.fileId, drive)`
3. If recovered: calls `updatePathByFieldRef(resourceId, fieldRef, oldPath, newPath)` and `movePathFileIdRecord`
4. If not recovered: calls `markPathMissingByFieldRef(resourceId, fieldRef, currentPath)`
5. Emits `paths:updated` with `{ resourceId }` so the renderer patches the single resource

**Add / addDir:** Correlates by basename with recent unlinks (2 s window). If a match is found, updates all matching stored paths and their `path_file_ids` records to the new location.

---

## 15. Instant Search (Keyboard-Triggered)

Typing a printable character while no input is focused activates the instant search bar, which appears at the top of the center panel (below the page header, above the content). The same `ProjectSearchBar` component is used on all pages; only the search function and results differ per page.

**Active pages and their search scope:**

| Page | Searches |
|---|---|
| Project page | Resources within that project |
| Home page | Resources + project names + tag category names across all projects |
| Types page | Type names, abbreviations, field names |
| All Tags page | Tag names + category names |
| Search page | Resources across all projects (phrase + tag chip filtering) |

**Keyboard behaviour (consistent across all pages):**

- Any printable key while unfocused → activate search bar, first key becomes the initial input
- **Ctrl+V** while unfocused → paste clipboard text as initial search value (also works to append when search is already active but input not focused)
- Escape while search bar visible and no input focused → clear and hide
- Escape inside the search bar input → dismiss (same as above)
- × button → clear and hide
- Subsequent keypresses while search is active but focus has drifted → routed to the search input via `searchBarRef.current?.focusAndAppend(char)`
- Navigating away clears search (each page owns its own search state; components unmount on navigation)

**Implementation pattern per page:**

```tsx
const [searchActive, setSearchActive] = useState(false)
const [searchInitialKey, setSearchInitialKey] = useState('')
const [searchTerms, setSearchTerms] = useState<string[]>([])
const searchBarRef = useRef<ProjectSearchBarHandle>(null)

useEffect(() => {
  function onKeyDown(e: KeyboardEvent) {
    if (/* modal/dialog open check */) return
    const target = e.target as HTMLElement
    const isInputFocused = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
    if (e.key === 'Escape' && searchActive && !isInputFocused) { e.preventDefault(); handleDismiss(); return }
    // Ctrl+V: paste into search
    if (e.ctrlKey && e.key === 'v' && !isInputFocused) { e.preventDefault(); navigator.clipboard.readText().then(...); return }
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return
    if (searchActive) { if (!isInputFocused) { e.preventDefault(); searchBarRef.current?.focusAndAppend(e.key) }; return }
    if (isInputFocused) return
    e.preventDefault(); setSearchInitialKey(e.key); setSearchActive(true)
  }
  document.addEventListener('keydown', onKeyDown)
  return () => document.removeEventListener('keydown', onKeyDown)
}, [searchActive, /* page-specific modal deps */])

// In JSX, inside the flex-col container, after the page header:
{searchActive && (
  <div className="px-4 py-2 border-b border-gray-700/60 flex-shrink-0">
    <ProjectSearchBar ref={searchBarRef} initialValue={searchInitialKey}
      onTermsChange={setSearchTerms} onDismiss={handleDismiss} placeholder="…" />
  </div>
)}
```

**Home page special case:** Home also persists search state in `uiStore.homeSearchState` (`{ chips: SearchChip[], inputText: string }`) and restores it on back-navigation (`dispatchHomeNav('restore')`). Fresh navigation (`dispatchHomeNav('fresh')`) clears the search.

---

## 16. Search Field Filtering

**Chip search scope:** Plain text chips search all fields (name, description, tags, type fields) via `matchesSearchTerm`. Tag chips (purple, `#` prefix) search tags only — resource tags for resources, project labels for projects. Both chip types can coexist with AND logic.

**Rule:** Always use `matchesSearchTerm(resource, term, typeDefinitions)` from `src/utils/searchUtils.ts` when building search text for a resource. Never search raw `extra` JSON directly.

`matchesSearchTerm` filters extra fields by the resource's current `type_id` prefix: only keys starting with `<resource.type>__` are searched. This prevents stale field values from a previous type assignment from appearing in results.

```ts
// Correct
import { matchesSearchTerm } from '../utils/searchUtils'
const matches = matchesSearchTerm(resource, term, typesList)

// Wrong — searches all extra fields including stale data from prior types
const raw = JSON.stringify(resource.extra)
if (raw.includes(term)) { ... }
```

Apply this rule in every context where resource fields are searched: project search, home search, and any future feature that filters resources.

### Search result click animation

In search results, matched text in name, description and tags is highlighted inline (bold + underline). Matched field values trigger a pulse animation on the corresponding field row in the metadata panel when the resource is clicked. No card-level flash animation is used in search results.

Implementation: pass `flashMatchedFields` to `ResourceCard` only when field keys are present (`fields?.length ? fields : undefined`). An empty array or `undefined` suppresses all animation; a non-empty array targets metadata panel field rows.

Field flash animation in the metadata panel uses a `pointerEvents: none` absolutely-positioned overlay on the `field-row-container`. This ensures the flash covers all child elements (labels, inputs, buttons) uniformly without interfering with interaction. The overlay uses the `fieldFlash` CSS keyframe (single smooth arc: opacity 0 → 0.25 at 50% → 0 at 100%, 1000ms ease-in-out, no plateau) and is injected and removed via DOM (no React re-render). Each flashable field row must have `position: relative`, `overflow: hidden`, `padding: 10px`, and `border-radius: var(--border-radius-md)` on its container div. The 10px padding creates breathing room between the content and the flash overlay edges. `overflow: hidden` clips horizontal overflow (e.g. from `-mx-2` negative-margin display divs) so no child element escapes the flash boundary; it does not clip vertical growth because the container height is determined by its children. The flash overlay itself uses `border-radius: var(--border-radius-md)` to match the container corners. Child inputs and textareas must use `width: 100%` to stay within the container width.

### Missing linked path display

`LinkedPathsField.tsx` reads `missing?: boolean` from each `LinkedPath` entry. Missing entries render in a red bordered box with "File not found", an "Update path" (file picker) button, and a "Remove" button.

---

## 17. Count Badges

Whenever displaying a count of items (search results, group members, section totals, etc.) use the `CountBadge` component from [src/components/common/CountBadge.tsx](src/components/common/CountBadge.tsx). Never style count badges ad-hoc.

Style (circular, matching across the app):

- Background: app primary accent color (#3b82f6) at 15% opacity
- Border: app primary accent color at 40% opacity, 0.5px
- Text: primary text color (#f3f4f6), full contrast
- Font size: 11px
- Size: 20×20px minimum, border-radius 50% (circle)
- For counts > 99, display "99+", pill shape: height 20px, border-radius 10px, padding 0 6px
- Number centered horizontally and vertically (inline-flex)

Applied to:

- Home screen search section headers (Projects, Resources)
- Group view project count badges
- Needs Attention section header count and per-project item counts
- Recently Accessed section header count
- Any other count badge in the app

---

## 18. Search Inputs

All search inputs must use the `SearchInput` component from [src/components/common/SearchInput.tsx](src/components/common/SearchInput.tsx). It includes:

- A × clear button that appears when the field has content (positioned inside the input on the right edge)
- Clicking × clears the value and re-focuses the input
- Escape key clears the input value

```tsx
<SearchInput value={query} onChange={setQuery} placeholder="Search…" />
```

The sidebar compound search (chip-based, with autocomplete dropdown) is a special case — it has its own × clear-all button built in and cannot be replaced with `SearchInput`. All other search inputs should use `SearchInput`.

The `ProjectSearchBar` component (used on all page-level instant search bars) already includes its own × button and Escape handling. It is the correct component for full-featured chip + tag searches.

---

## 19. Border Radius Scale

Three CSS variables define the radius scale for the entire app. Always use these — never hardcode radius values. New UI elements must use the appropriate variable based on their size category.

```css
--border-radius-sm: 3px;   /* tags, badges, chips, small pills */
--border-radius-md: 4px;   /* buttons, inputs, panels — NOT cards */
--border-radius-lg: 6px;   /* modals, dropdowns, larger containers */
```

Applied elements by variable:

| Variable | Applied to |
| --- | --- |
| `--border-radius-sm` | Tag pills everywhere, search chips, project label chips, abbreviation badges, status badges ("missing", "needs attention"), CountBadge pill (>99 stays pill-shaped, ≤99 stays circular via `border-radius: 50%`) |
| `--border-radius-md` | All `button`, `input`, `textarea` (global CSS rule), search/tag input containers, field flash containers (`Section` in MetadataPanel), the flash overlay itself, note drop-target overlays, drag indicators |
| `--border-radius-lg` | All modals and floating panels: ConfirmDialog, ProjectForm, ResourceForm, TypeEditor, ColorPickerPanel, GroupView delete dialog |

**Exceptions — do NOT add border-radius to:**

- Resource cards (sharp corners — `borderRadius: 0` or no border-radius set)
- Type group header buttons in ProjectPage (card-like, `borderRadius: 0` to override global button rule)
- Recently accessed row buttons in Home.tsx (card-like, `borderRadius: 0` to override global button rule)
- Full-width horizontal section dividers (`.border-t`, `.border-b` separators between layout panels)
- The app window frame
- CountBadge for counts ≤99 uses `border-radius: 50%` to stay circular, overriding the global button rule

**Implementation:** Global `button`, `input`, `textarea` rules in `index.css` handle most cases automatically. Per-element inline `style={{ borderRadius: 'var(--border-radius-sm)' }}` (or `-md` / `-lg`) is added to elements that need a different category or override.

---

## 20. Sidebar List-Area Right-Click Zone

The sidebar list area (the flex-1 scroll container that holds all project items and the GroupView) has a catch-all `onContextMenu` handler on the container. It fires when no project item or group header intercepted the event (both call `e.stopPropagation()` on their own context menus).

- **List view**: fires `api.showContextMenu({ type: 'sidebar-list-empty' })` — menu: "New project", "Expand all", "Collapse all"
- **Group view**: the container prevents the native browser context menu; GroupView's own `onContextMenu` handles all empty-space clicks and shows `api.showContextMenu({ type: 'group-view-empty' })` — menu: "New group", "New project", "Expand all", "Collapse all"

Do NOT use `e.target === e.currentTarget` as a guard — that fails when clicking on padding/gaps between items. The `stopPropagation` pattern on child items is the correct approach.

---

## 21. Linked Files / Folders Lists

All linked file/folder lists must use the `LinkedFilesList` component from [src/components/common/LinkedFilesList.tsx](src/components/common/LinkedFilesList.tsx). Never implement linked files ad-hoc.

```tsx
<LinkedFilesList
  paths={paths}           // LinkedPath[] — { path, kind, missing? }
  onChange={setPaths}
  accentColor={typeColor} // optional: used for selected pill highlight
  readOnly={false}        // optional: hides add/remove buttons
/>
```

**Selection and copy:** Click a pill to select it (highlighted with `accentColor`). Ctrl+click adds to selection. Clicking empty space deselects all. When pills are selected, Ctrl+C copies the paths to clipboard and shows the copy notification.

**Pill interaction model:**

- `user-select: none` on all pill elements by default — text selection is disabled in the truncated view.
- **Single click** → select / deselect the pill (highlighted with `accentColor`). Ctrl+click adds to selection.
- **Fast double-click** (< 300 ms between clicks, fires browser `dblclick`) → opens the file or folder.
- **Slow double-click** (300–800 ms between clicks) → expands the pill inline to show the full path as a read-only selectable input (`user-select: text`, `readOnly`). Clicking outside or pressing Escape collapses it back.
- **Right-click** → native context menu: "Open file" (files only), "Open location", "Copy path". "Copy path" writes to clipboard and shows a `Path copied: [full path]` notification via `contextmenu:action { action: 'linked-path:copy' }`.
- **Ctrl+C** (when pills selected) → copies paths; shows `Path copied: [path]` for a single path, `Copied: N paths` for multiple.
- **Click outside** the component → clears all selection (document-level click listener on the component's container ref).

**Copy notification for paths:** Notifications that start with `"Path copied:"` are displayed as-is in `CopyNotification` (no `"Copied: "` prefix added).

**IPC:** `api.showContextMenu({ type: 'linked-path', path, kind })` triggers `buildLinkedPathMenu` in `contextmenu.ts`. The `linked-path:copy` action is handled in `AppLayout.onContextMenuAction`.

**Field type:** `linked_files` is a valid custom type field type. Its value is stored in `extra` as a JSON string of `LinkedPath[]` under the namespaced key `${typeId}__${fieldKey}`.

---

## 22. File Watcher Configuration UI

File watcher configuration uses the `WatcherConfigEditor` component from [src/components/projects/WatcherConfigEditor.tsx](src/components/projects/WatcherConfigEditor.tsx). Never duplicate watcher config UI.

```tsx
<WatcherConfigEditor
  config={watcherConfig}
  onChange={handleChange}
  compact={false}  // true = info panel layout (no outer border, always expanded when enabled)
/>
```

- `compact=false` (default): full form layout with outer `border-t`, collapsible when disabled.
- `compact=true`: no outer border, integrates into an existing Section; config visible when enabled.

**Extensions empty = watch all:** When the extensions list is empty the watcher matches all file types. The hint "Empty = watch all file types" is shown below the extensions field in both layouts.

**Watcher paths:** The watcher uses `whitelist` (explicit paths) if non-empty, otherwise falls back to `project.rootPath`. If both are empty, the watcher is skipped even if enabled.

---

## 23. Portal Dropdowns in Constrained Containers

Dropdowns rendered inside small windows (e.g. the quick-entry popup) or inside containers with `overflow: hidden / auto` must use `createPortal` to escape overflow clipping.

**Pattern:**

```tsx
import { createPortal } from 'react-dom'

const triggerRef = useRef<HTMLButtonElement>(null)
const dropdownRef = useRef<HTMLDivElement>(null)
const [triggerRect, setTriggerRect] = useState<DOMRect | null>(null)

function openDropdown() {
  setTriggerRect(triggerRef.current!.getBoundingClientRect())
  setOpen(true)
}

// Close on outside click
useEffect(() => {
  if (!open) return
  function onMouseDown(e: MouseEvent) {
    const t = e.target as Node
    if (triggerRef.current?.contains(t) || dropdownRef.current?.contains(t)) return
    closeDropdown()
  }
  document.addEventListener('mousedown', onMouseDown)
  return () => document.removeEventListener('mousedown', onMouseDown)
}, [open])

// Open upward: bottom of dropdown = top of trigger
const dropdown = open && triggerRect
  ? createPortal(
      <div
        ref={dropdownRef}
        style={{
          position: 'fixed',
          bottom: window.innerHeight - triggerRect.top + 2,  // opens above trigger
          left: triggerRect.left,
          width: triggerRect.width,
          maxHeight: 280,
          overflowY: 'auto',
          zIndex: 9999,
        }}
      >
        {/* dropdown content */}
      </div>,
      document.body,
    )
  : null
```

- Render via `createPortal(content, document.body)` so the dropdown is a direct child of `<body>` and escapes all ancestor `overflow` constraints.
- Position using `getBoundingClientRect()` on the trigger button each time the dropdown opens (rect can change if the window scrolls or resizes).
- Opening upward: `bottom = window.innerHeight - triggerRect.top + gap`. This pins the dropdown's bottom edge just above the trigger's top edge.
- Use a `mousedown` listener (not `click`) on `document` to detect outside clicks, checking both the trigger ref and the dropdown ref before closing.

**Applied to:** QuickEntry TypeDropdown (`src/popup/QuickEntry.tsx`).

---

## 24. Panel Height Chain

For any scrollable side panel (metadata panel, info panel) to work correctly, every ancestor in the layout chain must have a definite, constrained height. Missing a single `height` in the chain causes the panel to grow with content instead of scrolling.

**Required chain:**

```text
html, body                   → height: 100vh; overflow: hidden
AppLayout root div           → height: 100vh (h-screen)
Column wrapper (flex item)   → height: 100%  (explicit, not just align-self: stretch)
Panel outer div              → height: 100%; display: flex; flex-direction: column; overflow: hidden
Panel header                 → flex-shrink: 0  (never shrinks)
Panel scrollable body        → flex: 1; min-height: 0; overflow-y: auto
```

`align-self: stretch` alone on a flex item does NOT reliably establish a definite height for `height: 100%` on grandchildren across all Chromium/Electron versions. Always set `height: 100%` explicitly on column wrapper divs.

---

## 25. Type Behaviour Is Field-Type Driven

Type behaviour is driven entirely by field type definitions and type properties (`openFieldKey`, `copyFieldKey`, `field.hidden`, `field.renderMarkdown`). **Never check for specific type IDs like `'file'`, `'link'`, `'credential'`, or `'note'` in conditional logic.**

The only exception is `type === 'unassigned'` which has special protection rules (cannot be pinned, favourited, or opened; dashed left border).

Conversion rules:

| Behaviour | Check |
| --- | --- |
| Open with default app | `openFieldKey` field has `type === 'path'` |
| Open in browser | `openFieldKey` field has `type === 'url'` |
| Reveal in Explorer | `openFieldKey` field has `type === 'path'` and has a value |
| Hide content by default | field has `hidden: true` |
| Render markdown | field has `renderMarkdown: true` |
| Accept file drag-drop | type has a field of `type === 'linked_files'` |
| Track path / detect missing | type has `openFieldKey` pointing to a `'path'` field |

**TypeField types** (complete list as of v16):

| Type | Description |
|---|---|
| `text` | Single-line text input |
| `textarea` | Multi-line text input |
| `path` | File system path; enables open/reveal; tracked by pathTracker |
| `url` | URL; enables open in browser |
| `linked_files` | JSON array of `{ path, kind, missing? }` objects; rendered by LinkedFilesList |
| `linked_resources` | Linked resources field (UI renders resource links) |

---

## 26. Zustand Store Architecture

Five stores manage all client-side state. All stores use Zustand's `create`. All async operations call `window.electronAPI` (accessed via `api` from `src/utils/ipc.ts`).

### `useProjectStore` ([src/store/projectStore.ts](src/store/projectStore.ts))

```ts
projects: Project[]
fetchProjects(): Promise<void>
createProject(data: CreateProjectInput): Promise<Project>
updateProject(id, data: UpdateProjectInput): Promise<Project>
deleteProject(id): Promise<void>
removeFromStore(id): void        // optimistic removal (no API call)
patchProject(project: Project): void  // in-place update (used by context menu actions)
toggleProjectFavourite(id): Promise<Project>
```

### `useResourceStore` ([src/store/resourceStore.ts](src/store/resourceStore.ts))

Resources are stored per-project: `resourcesByProject: Record<string, Resource[]>`.

```ts
resourcesByProject: Record<string, Resource[]>
fetchByProject(projectId): Promise<void>
createResource(data): Promise<Resource>
updateResource(id, data): Promise<Resource>
deleteResource(id): Promise<void>
removeFromStore(id): void              // optimistic, no API call
removeResourcesByType(typeId): void   // removes from all projects
togglePin(id): Promise<Resource>
toggleFavourite(id): Promise<Resource>
patchResource(resource: Resource): void  // in-place update across all projects
reorderResources(projectId, typeId, orderedIds): Promise<void>  // optimistic + persists
```

The `applyResourcePatch` helper iterates all project buckets to find and update a resource by id.

### `useTypeStore` ([src/store/typeStore.ts](src/store/typeStore.ts))

```ts
types: ResourceTypeDefinition[]
fetchTypes(): Promise<void>
createType(data: CreateTypeInput): Promise<ResourceTypeDefinition>
updateType(id, data: UpdateTypeInput): Promise<ResourceTypeDefinition>
deleteType(id): Promise<void>
reorderTypes(orderedIds): Promise<void>  // optimistic + persists
```

### `useUIStore` ([src/store/uiStore.ts](src/store/uiStore.ts))

All ephemeral UI state (no persistence across reloads):

```ts
activePage: 'home' | 'settings' | 'allTags' | 'types' | 'search' | { type: 'project'; projectId: string }
selectedResourceId: string | null
editingResourceId: string | null      // triggers ResourceForm
editingProjectId: string | null       // triggers ProjectForm
editingTypeId: string | null          // triggers TypeEditor
deletedResourceIds: string[]          // prevents deleted items from re-appearing
dismissedAttentionIds: string[]       // dismissed from attention queue (session only)
collapsedTypeGroups: Record<string, string[]>  // projectId → collapsed typeIds
pendingTagFilter: string | null       // tag ID to pre-filter on home navigation
animationTarget: AnimationTarget | null  // drives field flash animation
homeSearchState: HomeSearchState | null  // persisted search across home nav
homeNavEvent: { type: 'fresh'|'restore'; ts: number } | null
copyNotification: { text: string; version: number; kind?: 'copy'|'warning' } | null
errorNotification: { message: string; detail: string; version: number } | null
modalStack: string[]                  // see Section 11
pendingSidebarListCmd: SidebarListCmd | null
pendingSidebarProjectCmd: SidebarProjectCmd | null
pendingGroupViewCmd: GroupViewCmd | null
pendingProjectViewCmd: ProjectViewCmd | null
projectInfoPanelOpen: boolean
activeMultiSelectIds: string[]        // resource IDs in multi-select mode
```

`setActivePage` resets `animationTarget`, `projectInfoPanelOpen`, `selectedResourceId`, and `activeMultiSelectIds`.

### `useTagStore` ([src/store/tagStore.ts](src/store/tagStore.ts))

Minimal store — only used for search autocomplete:

```ts
tags: Tag[]
fetchTags(): Promise<void>
```

---

## 27. Application Layout and Panel Resize

`AppLayout` ([src/components/layout/AppLayout.tsx](src/components/layout/AppLayout.tsx)) is the root layout component. Structure:

```
AppLayout (100vh, flex-col)
├── Titlebar (custom frameless window chrome)
└── Content row (flex-1, flex-row)
    ├── Sidebar (width: sidebarWidth)
    ├── PanelDragHandle (4px resize grab area)
    ├── MainPanel (flex-1)
    └── [optional] Right panel (width: metadataWidth)
        ├── PanelDragHandle
        └── MetadataPanel | ProjectInfoPanel | MultiSelectTagPanel
```

**Panel width constraints:**

| Panel | Min | Max | Default | localStorage key |
|---|---|---|---|---|
| Sidebar | 160px | 320px | 200px | `devhub_sidebar_width` |
| Metadata / right panel | 240px | 480px | 280px | `devhub_metadata_width` |

Resize state is managed via `resizingRef` (a ref, not state) to avoid re-renders during drag. Width is clamped during drag via `mousemove` on `document`, then saved to localStorage on `mouseup`.

`PanelDragHandle` renders a 4px-wide div that shows a 1px visual line on hover.

**Global keyboard shortcuts registered in AppLayout:**

- Configurable "home key" (default `Backspace`) + mouse button 3 (browser back button) → navigate home and restore search state
- `Ctrl+C` when a resource is selected and no input is focused → copy `copyFieldKey` value (or linked_files paths) to clipboard with notification

---

## 28. SortableJS Drag-and-Drop Reorder

Drag-and-drop reordering uses [SortableJS](https://sortablejs.github.io/Sortable/) in three places. All use the same pattern: a `useRef` for the sortable instance, created/destroyed when the component mounts or search toggles.

### Type group reorder (ProjectPage)

- Container: `typeListRef` (the outer `div` wrapping type group sections)
- Handle class: `.type-group-handle` (the entire group header)
- `filter: 'button, input'` prevents SortableJS from hijacking clicks on buttons
- **Pre-drag collapse:** On drag start, records current collapsed state and adds `.groups-dragging` CSS class to visually collapse all groups (avoids layout jumps). After drag end, restores the pre-drag collapsed state via `collapseAllTypeGroups`
- **Reorder persisted** via `reorderTypes(newOrder)` which calls `resourceTypes:reorder`

### Resource reorder within type groups (ProjectPage)

- One SortableJS instance per type group, stored in `resourceSortablesMap`
- Created via stable per-typeId ref callbacks (`resourceCallbackRefs`) so they survive parent re-renders
- `onMove` guard prevents dragging favourited resources into non-favourite positions and vice versa
- Reorder persisted via `reorderResources(projectId, typeId, orderedIds)` which calls `resources:reorder`
- **Disabled** while multi-select is active (`activeMultiSelectIds.length > 0`)

### Group reorder (Sidebar)

- Container: `groupListRef` (the named-groups `div` in Sidebar)
- Handle class: `.group-drag-handle` (the entire group header)
- Pre-drag collapse: records current collapsed state, restores on drop or cancel
- Reorder persisted via `reorderGroups(newOrder)` → `projects:reorderGroups`

### Project reorder within group (Sidebar)

- One SortableJS instance per group, stored in `projectSortablesMap`
- `sort: true` allows within-group reordering; `group: 'sidebar-projects'` allows cross-group drag
- **Within-group drop** (`evt.from === evt.to`): reads new DOM order and calls `reorderProjectsInGroup(ids)` → `projects:reorderInGroup`
- **Cross-group drop** (drag onto a group header): reverts SortableJS DOM movement; reassigns via `updateProject(id, { groupName })`. Target group is determined by `dragOverGroupKey` (group header hover tracking), not by `evt.to`
- Pre-drag collapses all groups so only headers are visible as drop targets

### Type row reorder (Types page)

- Container: `listRef` (the types list div)
- Standard ghost/drag classes `type-dnd-ghost` / `type-dnd-drag`
- Reorder persisted via `reorderTypes(ids)` which calls `resourceTypes:reorder`

**Right-click cancel during drag:** All three reorder contexts intercept `contextmenu` events while dragging and dispatch a synthetic Escape keydown to cancel the drag.

**SortableJS and search:** All SortableJS instances are destroyed while search is active and recreated when search is dismissed, to prevent interference with filtered lists.

---

## 29. Multi-Select Resources

Multi-select is available on the ProjectPage resource list. It uses `uiStore.activeMultiSelectIds`.

**Entry:**
- `Ctrl+click` on a resource → enter multi-select, clicking resource joins/leaves the set
- `Shift+click` on a resource → range-select from anchor to clicked item (flat order across all type groups)

**Behaviour:**
- While `activeMultiSelectIds.length > 0`, `selectedResourceId` is cleared
- Anchor is updated on Ctrl+click but not on Shift+click
- First Shift+click uses the previously selected single resource as anchor (if applicable)
- `Escape` clears multi-select (before affecting search)
- `Delete` key while 2+ resources selected → shows ConfirmDialog for bulk delete
- SortableJS drag-reorder is disabled while multi-select is active

**Bulk action bar:** When 2+ resources are selected, a fixed bottom bar shows "N resources selected" + "Delete selected" + "Clear" buttons.

**MultiSelectTagPanel:** When `activeMultiSelectIds.length > 0` and no single resource or project info panel is open, the right panel shows `MultiSelectTagPanel` for bulk tag operations.

---

## 30. Settings Page

`src/pages/Settings.tsx` manages user preferences. Settings are split between two storage locations:

**Electron settings file** (`userData/devhub-settings.json`, via IPC):
- `hotkey` — global shortcut for the overlay (default: `CommandOrControl+Shift+Space`)
  - Registered via `settings:updateHotkey` IPC
  - Validated: must include Ctrl, Alt, or Win modifier

**localStorage** (renderer-side only):
- `devhub_theme` — `'light'` | `'dark'` | `'system'` (default: `'system'`)
  - Applied by adding `theme-light` or `theme-dark` class to `<html>`
  - System theme listens for `prefers-color-scheme` changes
- `devhub_hotkey` — cached copy of the registered hotkey (display only)
- `devhub_home_key` — key to navigate home when no input focused (default: `'Backspace'`)
  - Any single key is valid (no modifier required)
  - Mouse button 3 (browser back) always acts as home regardless of this setting

**Data management:**
- Export → `settings:exportData` → native save dialog → JSON file
- Import → file picker → JSON parse + validation → `settings:importData` → `window.location.reload()`

**Global ignore list** is managed in the Settings page via the `GlobalIgnoreList` component, which uses `watcher:getGlobalIgnore`, `watcher:addGlobalIgnore`, `watcher:removeGlobalIgnore`.

---

## 31. Window Architecture

The app runs three Electron windows:

### Main window (`createWindow` in `electron/main.ts`)
- 1200×800px, min 900×600px
- Frameless (`frame: false`, `titleBarStyle: 'hidden'`) — custom `Titlebar` component renders window controls
- Single-instance lock: second launch focuses existing window
- Close button hides to tray (window is not destroyed)
- Custom title bar emits `window:maximized` / `window:unmaximized` events

### Popup / QuickEntry window (`electron/modules/popup.ts`)
- 420×400px, always-on-top, no frame, not resizable, `skipTaskbar: true`
- Shown bottom-right of primary display
- Handles one file at a time; subsequent files queue (`queue: QuickEntryData[]`)
- Escape dismissed via `before-input-event` hook on both the popup and main window
- IPC: `popup:data`, `popup:save`, `popup:skip`, `popup:ignore`, `popup:resourceProcessed`
- Actions: Save (updates resource + clears watcher flag), Skip (remind later), Ignore (deletes record)

### Overlay window (`electron/modules/overlay.ts`)
- Shown via global hotkey (default `Ctrl+Shift+Space`, configurable in Settings)
- `overlay:hide` IPC channel hides it from the renderer side

### Tray (`electron/modules/tray.ts`)
- Created at startup, visible in system tray
- Clicking the tray icon shows/focuses the main window
- Created after main window is ready

---

## 32. Tag Categories

Tag categories are a way to group tags on the All Tags page. They are **distinct** from project labels (project-specific chips) and group tags (group-level taxonomy); tag categories are a global organizational layer on top of the global tag list.

### Data model

```sql
-- migration v19
CREATE TABLE tag_categories (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- category_id FK added to tags table ON DELETE SET NULL
ALTER TABLE tags ADD COLUMN category_id TEXT REFERENCES tag_categories(id) ON DELETE SET NULL;
```

- Each tag belongs to at most one category (`category_id` nullable).
- Deleting a category sets all its tags' `category_id` to NULL (moves them to Uncategorized).
- Category names must be unique.

### AllTags page layout

- Categories are rendered as collapsible sections (using `CollapsePanel`).
- An **Uncategorized** section always appears last, hidden when empty (unless a drag is in progress).
- Clicking a category header selects it (keyboard highlight); slow-double-click (250–800ms gap) triggers inline rename.
- Tags within a category can be dragged to another category section (HTML5 drag-and-drop, `draggable` attribute).
- Dropping a tag on a category section header or body calls `api.updateTag(id, { categoryId })`.
- Right-clicking a tag shows: Rename, Delete, "Move to category →" submenu (all categories + Uncategorized).
- Right-clicking a category header shows: "Rename category", "Delete [name]".
- Right-clicking empty space shows: "New category".

### New category flow

1. `createNewCategory()` picks a unique name (`"New category"`, `"New category 2"`, …), calls `api.createTagCategory(name)`, reloads, then immediately enters rename mode for the new category.
2. `isNewCategoryRef` tracks whether the current rename target was just created.
3. If the user presses Escape during rename of a newly-created category, it is deleted automatically (cancel = undo creation). For existing categories Escape discards only the rename.

### Search interaction

- Typing activates the `ProjectSearchBar` (instant search pattern, see Section 15).
- Search matches tag names **and** category names. When a category name matches, all its tags are shown even if the tags themselves don't match the term.

### Auto-apply tags on resource creation

`ResourceTypeDefinition.autoTags: string[]` (stored as JSON in `resource_types.auto_tags`, migration v20). When a resource is created with a type that has `autoTags`, the IPC handler (`resources:create`) calls `applyAutoTags` which merges the auto tags into the resource's tag set. Tags are also applied when a resource's type changes (`resources:update` with a different `type`). Configured in the TypeEditor form via a `TagInput` component.
