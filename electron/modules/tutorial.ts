// First-run onboarding tutorial: seeds a real "DevHub Tutorial" workspace
// (groups, projects, resource cards, tags, a live watch folder) backed by an
// on-disk demo folder, and supports surgical delete + restore.
//
// Design: docs/onboarding-tutorial-phase1-audit.md. All entities are created via
// the existing pure database functions; deletion is driven by a manifest of the
// exact ids/tag-names seeded, so user data is never touched.
import { app } from 'electron'
import fs from 'fs'
import { join } from 'path'
import {
  createGroup,
  createProject,
  toggleProjectFavourite,
  touchResource,
  getGroups,
  getProjectById,
  setGroupTags,
  setResourceTags,
  createWatchFolder,
  assignFolderToProject,
  deleteWatchFolder,
  deleteProject,
  deleteGroup,
  getAllTagsWithCounts,
  deleteTag,
} from './database'
import { createResourceWithSideEffects } from './resourceService'
import { watcherService } from './watcher'
import { pathTrackerService } from './pathTracker'
import * as settingsStore from './settingsStore'
import type { TutorialManifest } from './settingsStore'
import { TUTORIAL_BLUEPRINT, type SeedResourceSpec } from './tutorialContent'

const MANIFEST_VERSION = 1
const DEMO_FOLDER_NAME = 'DevHub Tutorial'

export interface TutorialStatus {
  present: boolean
  folderPath: string | null
}

function demoFolderPath(): string {
  // App-owned, co-located with devhub.db — safe to delete wholesale, no OneDrive
  // / permission surprises (Phase 1 decision 1).
  return join(app.getPath('userData'), DEMO_FOLDER_NAME)
}

function tutorialSourceDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'tutorial')
    : join(app.getAppPath(), 'resources', 'tutorial')
}

// Windows can transiently deny a file op (antivirus/indexer, or a watch handle
// mid-release) with these codes; a short synchronous backoff usually clears it.
const TRANSIENT_FS_CODES = new Set(['EPERM', 'EIO', 'EBUSY', 'EACCES', 'ENOTEMPTY'])

// Synchronous sleep. copyDemoFolder runs synchronously during first-run seeding
// (before the watcher starts, by design), so the retry can't go async without
// reordering boot. Atomics.wait on a never-notified buffer just blocks `ms`.
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

// Run a filesystem op, retrying a few times on transient Windows lock errors.
function withFsRetry(label: string, op: () => void): void {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try { op(); return }
    catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (attempt < 4 && code && TRANSIENT_FS_CODES.has(code)) {
        console.warn(`[Tutorial] ${label} attempt ${attempt} failed (${code}); retrying…`)
        sleepSync(150 * attempt)
        continue
      }
      throw err
    }
  }
}

// Copy the bundled demo files into place. Merge (never wipe): a Restore must not
// destroy files the user added to the demo workspace. Degrades gracefully —
// missing source just means file cards point at a path that isn't there yet.
function copyDemoFolder(dest: string): void {
  const src = tutorialSourceDir()
  if (!fs.existsSync(src)) {
    console.warn(`[Tutorial] bundled demo folder not found at ${src}; file cards will be missing`)
    return
  }
  try {
    withFsRetry('copy demo folder', () => fs.cpSync(src, dest, { recursive: true }))
  } catch (err) {
    console.error('[Tutorial] failed to copy demo folder:', err)
  }
}

// groups.name is UNIQUE; never adopt a user's same-named group (Phase 1 decision 4).
function resolveSeedGroupName(desired: string, taken: Set<string>): string {
  if (!taken.has(desired)) return desired
  let candidate = `${desired} (Tutorial)`
  let n = 2
  while (taken.has(candidate)) candidate = `${desired} (Tutorial ${n++})`
  return candidate
}

function resourceContentFor(spec: SeedResourceSpec, folderPath: string): string {
  if (spec.type === 'file') return spec.file ? join(folderPath, spec.file) : ''
  return spec.content ?? ''
}

export function seedTutorial(opts: { attachWatcher?: boolean } = {}): TutorialManifest {
  const folderPath = demoFolderPath()
  copyDemoFolder(folderPath)

  const manifest: TutorialManifest = {
    version: MANIFEST_VERSION,
    seededAt: Date.now(),
    folderPath,
    groupIds: [],
    projectIds: [],
    resourceIds: [],
    tagNames: [],
    watchFolderId: null,
  }

  // Only resource tags live in the global `tags` table and need an unused-check on
  // delete; project/group tags cascade with their owner, so they're not tracked here.
  const resourceTagNames = new Set<string>()
  const existingGroupNames = new Set(getGroups().map((g) => g.name))
  const projectIdByPath = new Map<string, string>()

  for (const groupSpec of TUTORIAL_BLUEPRINT.groups) {
    const groupName = resolveSeedGroupName(groupSpec.name, existingGroupNames)
    existingGroupNames.add(groupName)
    const group = createGroup(groupName)
    manifest.groupIds.push(group.id)
    if (groupSpec.tags?.length) setGroupTags(group.id, groupSpec.tags)

    for (const projectSpec of groupSpec.projects) {
      const project = createProject({
        name: projectSpec.name,
        description: projectSpec.description,
        color: projectSpec.color,
        groupName, // group already created → INSERT OR IGNORE no-op
        projectTags: projectSpec.tags,
      })
      manifest.projectIds.push(project.id)
      projectIdByPath.set(`${groupSpec.name}//${projectSpec.name}`, project.id)
      // Surface a starting point on the Home dashboard's "Favourited Projects".
      if (projectSpec.favourite) toggleProjectFavourite(project.id)

      for (const r of projectSpec.resources) {
        const resource = createResourceWithSideEffects({
          projectId: project.id,
          type: r.type,
          name: r.name,
          description: r.description,
          content: resourceContentFor(r, folderPath),
          isFavourite: r.favourite,
        })
        manifest.resourceIds.push(resource.id)
        if (r.tags?.length) {
          setResourceTags(resource.id, r.tags)
          for (const t of r.tags) resourceTagNames.add(t)
        }
        // Seed "Recently accessed" on Home so first-run users have a clear first click.
        if (r.recent) touchResource(resource.id)
      }
    }
  }
  manifest.tagNames = [...resourceTagNames]

  // Live watch folder on the demo inbox → assigned to the target project.
  const { group, project } = TUTORIAL_BLUEPRINT.watchTarget
  const watchProjectId = projectIdByPath.get(`${group}//${project}`)
  if (watchProjectId) {
    const watchPath = join(folderPath, TUTORIAL_BLUEPRINT.watchSubfolder)
    try { fs.mkdirSync(watchPath, { recursive: true }) } catch { /* best effort */ }
    const folder = createWatchFolder({
      path: watchPath,
      label: TUTORIAL_BLUEPRINT.watchLabel,
      extensions: [],
      blacklist: [],
      depth: 10,
    })
    assignFolderToProject(folder.id, watchProjectId, TUTORIAL_BLUEPRINT.watchDefaultTags)
    manifest.watchFolderId = folder.id
    // First-run seeding runs BEFORE watcherService.start(), which will attach this
    // folder itself — so we only attach here for a runtime Restore.
    if (opts.attachWatcher) watcherService.addFolder(folder)
  }

  settingsStore.saveTutorialManifest(manifest)
  return manifest
}

// Auto-seed on the very first launch only. Marks the gate even on failure so a
// broken seed doesn't retry on every launch.
export function seedTutorialIfFirstRun(): void {
  if (settingsStore.wasTutorialSeeded()) return
  try {
    seedTutorial()
  } catch (err) {
    console.error('[Tutorial] first-run seed failed:', err)
  } finally {
    settingsStore.markTutorialSeeded()
  }
}

export function getTutorialStatus(): TutorialStatus {
  const manifest = settingsStore.getTutorialManifest()
  if (!manifest) return { present: false, folderPath: null }
  const present = manifest.projectIds.some((id) => getProjectById(id) !== null)
  return { present, folderPath: manifest.folderPath }
}

export async function deleteTutorialAssets(opts: { deleteFolder?: boolean } = {}): Promise<TutorialStatus> {
  const manifest = settingsStore.getTutorialManifest()
  if (!manifest) return { present: false, folderPath: null }

  // 1. Watch folder: stop chokidar — awaited, so the OS handle is released before
  //    we touch the folder on disk — then delete rows (cascades project_watch_folders).
  if (manifest.watchFolderId) {
    await watcherService.removeFolder(manifest.watchFolderId)
    deleteWatchFolder(manifest.watchFolderId)
  }
  // 2. Projects: cascade-deletes their resources, resource_tags and project_tags.
  for (const id of manifest.projectIds) {
    if (getProjectById(id)) deleteProject(id)
  }
  // 3. Groups: now empty; cascade-deletes group_tags.
  for (const id of manifest.groupIds) deleteGroup(id)
  // 4. Global tags: delete ONLY those the user hasn't reused (count is now 0 after
  //    step 2 dropped the seeded resource_tags rows).
  if (manifest.tagNames.length) {
    const byName = new Map(getAllTagsWithCounts().map((t) => [t.name, t]))
    for (const name of manifest.tagNames) {
      const tag = byName.get(name)
      if (tag && tag.count === 0) deleteTag(tag.id)
    }
  }
  // 5. On-disk demo folder — opt-in only (Phase 1 decision 2). pathTracker also
  //    watches this tree (the seeded file cards live in it), so release its
  //    handles first — otherwise Windows leaves the directory in "delete pending"
  //    limbo and a later Restore can't recreate it (EPERM/EIO). resume() rebuilds
  //    the watcher from the now-tutorial-free path set.
  await pathTrackerService.suspend()
  try {
    if (opts.deleteFolder && manifest.folderPath) {
      withFsRetry('remove demo folder', () =>
        fs.rmSync(manifest.folderPath!, { recursive: true, force: true }))
    }
  } catch (err) {
    console.error('[Tutorial] failed to remove demo folder:', err)
  } finally {
    pathTrackerService.resume()
  }
  // Clear the manifest but keep _tutorialSeeded set so the tutorial never auto-reseeds.
  settingsStore.saveTutorialManifest(null)
  return { present: false, folderPath: opts.deleteFolder ? null : manifest.folderPath }
}

// User-triggered re-seed. Idempotent: if the assets are still present it's a no-op,
// never a second copy. A fresh seed mints new ids and a new manifest.
export function restoreTutorial(): TutorialStatus {
  const status = getTutorialStatus()
  if (status.present) return status
  const manifest = seedTutorial({ attachWatcher: true })
  return { present: true, folderPath: manifest.folderPath }
}
