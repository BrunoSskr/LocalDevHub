import chokidar, { FSWatcher } from 'chokidar'
import path from 'path'
import { randomUUID } from 'crypto'
import {
  getAllWatchFolders,
  getWatchFolderById,
  getWatchFolderAssignments,
  getProjectAssignedFolders,
  getGlobalIgnore,
  getResourceByPath,
  getResourceById,
  markResourceMissing,
  updateResourcePath,
  updateResource,
  updateWatchFolder,
  createResource,
  setResourceTags,
  insertWatcherEvent,
} from './database'
import { findFileByFileId } from './fileId'
import { getMainWindow } from './mainWindow'
import { runWithOrigin } from './dataBus'
import type { WatchFolder, ProjectWatchFolder, WatcherDryRunResult, WatcherRuleTier } from '../../src/types/index'

// Single-sourced four-tier classification cascade, reporting which tier produced
// the type so the `added` insert can record authoritative provenance (Phase B).
function resolveTypeWithProvenance(
  folder: WatchFolder,
  assignment: ProjectWatchFolder,
  ext: string,
): { type: string | null; tier: WatcherRuleTier } {
  if (ext && assignment.extensionTypes[ext]) return { type: assignment.extensionTypes[ext], tier: 'assignment-extension' }
  if (assignment.defaultType) return { type: assignment.defaultType, tier: 'assignment-default' }
  if (ext && folder.extensionTypes[ext]) return { type: folder.extensionTypes[ext], tier: 'folder-extension' }
  if (folder.defaultType) return { type: folder.defaultType, tier: 'folder-default' }
  return { type: null, tier: 'none' }
}

function resolveType(folder: WatchFolder, assignment: ProjectWatchFolder, ext: string): string | null {
  return resolveTypeWithProvenance(folder, assignment, ext).type
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildIgnored(folder: WatchFolder): (string | RegExp)[] {
  const globalIgnore = getGlobalIgnore()
  return [
    ...globalIgnore.map(
      (e) => new RegExp(`(^|[\\/\\\\])${escapeRegex(e.pattern)}([\\/\\\\]|$)`),
    ),
    ...folder.blacklist,
    /(^|[/\\])\../,
  ]
}

// Simulate what would happen if a file with this name appeared in the folder.
// Mirrors the 'add' handler's filter cascade (dotfile rule, global ignore,
// folder blacklist, extension filter) and the per-assignment routing /
// resolveType cascade. Path-dependent checks (deeper-folder precedence,
// dedup against existing resources) cannot be simulated from a bare filename.
export function dryRunWatcherFile(folderId: string, rawName: string): WatcherDryRunResult | null {
  const folder = getWatchFolderById(folderId)
  if (!folder) return null

  const fileName = path.basename(rawName.trim())
  const ext = path.extname(fileName).toLowerCase()

  if (fileName.startsWith('.')) {
    return { passesFilter: false, filterReason: 'Hidden files (dotfiles) are always ignored', projects: [] }
  }

  for (const entry of getGlobalIgnore()) {
    if (new RegExp(`(^|[\\/\\\\])${escapeRegex(entry.pattern)}([\\/\\\\]|$)`).test(fileName)) {
      return { passesFilter: false, filterReason: `Matches global ignore pattern "${entry.pattern}"`, projects: [] }
    }
  }

  for (const pattern of folder.blacklist) {
    const rx = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
    if (new RegExp(`^${rx}$`, 'i').test(fileName)) {
      return { passesFilter: false, filterReason: `Matches ignore pattern "${pattern}"`, projects: [] }
    }
  }

  if (folder.extensions.length > 0 && !folder.extensions.includes(ext)) {
    const reason = ext
      ? `Extension ${ext} is not in the filter (${folder.extensions.join(', ')})`
      : `File has no extension and the filter only allows ${folder.extensions.join(', ')}`
    return { passesFilter: false, filterReason: reason, projects: [] }
  }

  const assignments = getWatchFolderAssignments(folder.id).filter((a) => a.enabled)
  return {
    passesFilter: true,
    filterReason: null,
    projects: assignments.map((a) => ({
      projectId: a.projectId,
      tags: a.defaultTags,
      typeId: resolveType(folder, a, ext),
    })),
  }
}

// Normalise a path so prefix comparison works on both Windows and POSIX.
// Uses forward slashes and appends a trailing slash so that
// "C:/foo" does NOT match "C:/foobar".
function normPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/$/, '') + '/'
}

class WatcherService {
  private watchers = new Map<string, FSWatcher>()

  start(): void {
    const folders = getAllWatchFolders()
    for (const folder of folders) {
      if (folder.enabled) this.startFolder(folder)
    }
  }

  stop(): void {
    for (const [, watcher] of this.watchers) {
      watcher.close().catch(() => { })
    }
    this.watchers.clear()
  }

  restartFolder(folderId: string): void {
    const existing = this.watchers.get(folderId)
    if (existing) {
      existing.close().catch(() => { })
      this.watchers.delete(folderId)
    }
    const folder = getWatchFolderById(folderId)
    if (folder?.enabled) this.startFolder(folder)
  }

  restartProjectFolders(projectId: string): void {
    const assigned = getProjectAssignedFolders(projectId)
    for (const folder of assigned) {
      this.restartFolder(folder.id)
    }
  }

  addFolder(folder: WatchFolder): void {
    if (folder.enabled) this.startFolder(folder)
  }

  // Returns a promise that resolves once chokidar has released the OS handle.
  // Callers that then mutate the watched directory on disk (e.g. tutorial delete)
  // MUST await this: on Windows an open watch handle puts a removed directory into
  // "delete pending" limbo that a later recreation can't escape (EPERM/EIO).
  removeFolder(folderId: string): Promise<void> {
    const existing = this.watchers.get(folderId)
    if (!existing) return Promise.resolve()
    this.watchers.delete(folderId)
    return existing.close().catch(() => { })
  }

  private startFolder(folder: WatchFolder): void {
    const ignored = buildIgnored(folder)
    console.log(`[Watcher] Starting folder "${folder.label || folder.path}" (id=${folder.id})`)

    const watcher = chokidar.watch(folder.path, {
      ignored,
      persistent: true,
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 500, pollInterval: 100 },
      depth: folder.depth,
    })

    // Track recent unlinks for rename/move detection per project
    // Key: fileName, Value: Map<projectId, { time, resourceId }>
    const recentUnlinks = new Map<string, Map<string, { time: number; resourceId: string }>>()

    const folderLabel = folder.label || path.basename(folder.path)

    watcher.on('unlink', (filePath) => {
      const assignments = getWatchFolderAssignments(folder.id).filter((a) => a.enabled)
      if (assignments.length === 0) return

      const fileName = path.basename(filePath)
      // One id per physical unlink, shared across this file's per-project inserts
      // (captured by the per-assignment setTimeouts below) so fan-out groups exactly.
      const groupId = randomUUID()

      for (const assignment of assignments) {
        const resource = getResourceByPath(assignment.projectId, filePath)
        if (!resource) continue

        console.log(`[Watcher] unlink: ${filePath}, resourceId=${resource.id}`)
        if (!recentUnlinks.has(fileName)) recentUnlinks.set(fileName, new Map())
        recentUnlinks.get(fileName)!.set(assignment.projectId, { time: Date.now(), resourceId: resource.id })

        setTimeout(() => runWithOrigin('watcher', () => {
          const byProject = recentUnlinks.get(fileName)
          if (!byProject?.has(assignment.projectId)) return
          byProject.delete(assignment.projectId)
          if (byProject.size === 0) recentUnlinks.delete(fileName)

          if (resource.fileId) {
            const drive = filePath.charAt(0).toUpperCase()
            const newPath = findFileByFileId(resource.fileId, drive)
            if (newPath) {
              updateResourcePath(resource.id, newPath)
              insertWatcherEvent({ folderId: folder.id, projectId: assignment.projectId, resourceId: resource.id, eventType: 'moved', filePath: newPath, fileName, notes: JSON.stringify({ folderLabel, newPath, groupId }) })
              getMainWindow()?.webContents.send('watcher:fileMoved', { folderId: folder.id, projectId: assignment.projectId, resourceId: resource.id, newPath, fileName: path.basename(newPath) })
              return
            }
          }

          markResourceMissing(resource.id, true)
          insertWatcherEvent({ folderId: folder.id, projectId: assignment.projectId, resourceId: resource.id, eventType: 'missing', filePath, fileName, notes: JSON.stringify({ folderLabel, groupId }) })
          getMainWindow()?.webContents.send('watcher:fileMissing', { folderId: folder.id, projectId: assignment.projectId, resourceId: resource.id, filePath, fileName })
        }), 2000)
      }
    })

    watcher.on('add', (filePath) => runWithOrigin('watcher', () => {
      console.log(`[Watcher] add: ${filePath}`)
      try {
        const fileName = path.basename(filePath)
        const ext = path.extname(filePath).toLowerCase()
        // One id per physical add, shared across this file's per-project inserts
        // so the renderer can fan-out group exactly instead of by time window.
        const groupId = randomUUID()

        const assignments = getWatchFolderAssignments(folder.id).filter((a) => a.enabled)

        for (const assignment of assignments) {
          // Move detection: check if this file was recently unlinked in this project
          const byProject = recentUnlinks.get(fileName)
          const recent = byProject?.get(assignment.projectId)
          if (recent && Date.now() - recent.time < 2000) {
            byProject!.delete(assignment.projectId)
            if (byProject!.size === 0) recentUnlinks.delete(fileName)
            if (getResourceById(recent.resourceId)) {
              updateResourcePath(recent.resourceId, filePath)
              insertWatcherEvent({ folderId: folder.id, projectId: assignment.projectId, resourceId: recent.resourceId, eventType: 'moved', filePath, fileName, notes: JSON.stringify({ folderLabel, newPath: filePath, groupId }) })
              getMainWindow()?.webContents.send('watcher:fileMoved', { folderId: folder.id, projectId: assignment.projectId, resourceId: recent.resourceId, newPath: filePath, fileName })
              continue
            }
          }

          // Overlap check: skip only when a STRICTLY deeper (longer path) folder
          // also covers this file for this project. Equal-depth folders both proceed
          // so that two watchers on the same root can both contribute their default tags.
          const projectFolders = getProjectAssignedFolders(assignment.projectId)
          const normalFile = normPath(filePath)
          const thisDepth = normPath(folder.path).length
          const hasDeeperFolder = projectFolders.some(
            (pf) => pf.id !== folder.id &&
                    normalFile.startsWith(normPath(pf.path)) &&
                    normPath(pf.path).length > thisDepth,
          )
          if (hasDeeperFolder) {
            console.log(`[Watcher] Skipping ${filePath} for project ${assignment.projectId} — a deeper folder takes precedence`)
            continue
          }

          // Extension filter
          if (folder.extensions.length > 0 && !folder.extensions.includes(ext)) {
            console.log(`[Watcher] Extension "${ext}" not in folder filter, skipping`)
            continue
          }

          // Deduplicate: skip if resource with this path already exists in this project.
          // Merge default tags and resolve type conflicts from multiple watchers on the same folder.
          const existingResource = getResourceByPath(assignment.projectId, filePath)
          if (existingResource) {
            const existingTagNames = existingResource.tags.map((t) => t.name)
            const addedTags = assignment.defaultTags.filter((t) => !existingTagNames.includes(t))

            const resolvedType = resolveType(folder, assignment, ext)
            const prevType = existingResource.type
            let typeAction: 'none' | 'set' | 'conflict' = 'none'
            if (resolvedType) {
              if (prevType === 'unassigned') typeAction = 'set'
              else if (prevType !== resolvedType) typeAction = 'conflict'
            }

            if (addedTags.length > 0 || typeAction !== 'none') {
              const finalTags = addedTags.length > 0 ? [...existingTagNames, ...addedTags] : existingTagNames
              if (addedTags.length > 0) setResourceTags(existingResource.id, finalTags)
              if (typeAction === 'set') updateResource(existingResource.id, { type: resolvedType! })
              else if (typeAction === 'conflict') updateResource(existingResource.id, { type: 'unassigned' })
              insertWatcherEvent({
                folderId: folder.id,
                projectId: assignment.projectId,
                resourceId: existingResource.id,
                eventType: 'tags_merged',
                filePath,
                fileName,
                notes: JSON.stringify({
                  folderLabel,
                  action: 'dedup_merge',
                  existingTags: existingTagNames,
                  addedTags,
                  finalTags,
                  typeAction,
                  intendedType: resolvedType,
                  previousType: prevType,
                  finalType: typeAction === 'set' ? resolvedType : typeAction === 'conflict' ? 'unassigned' : prevType,
                  groupId,
                }),
              })
              console.log(`[Watcher] tags_merged for ${fileName}: added [${addedTags.join(', ')}], typeAction=${typeAction} from "${folderLabel}"`)
            }
            continue
          }

          // Auto-apply: create resource with resolved type and default tags
          const { type: resolvedType, tier: ruleTier } = resolveTypeWithProvenance(folder, assignment, ext)
          const resource = createResource({
            projectId: assignment.projectId,
            type: resolvedType ?? 'unassigned',
            name: fileName,
            content: filePath,
            addedViaWatcher: true,
          })

          if (assignment.defaultTags.length > 0) {
            setResourceTags(resource.id, assignment.defaultTags)
          }

          insertWatcherEvent({
            folderId: folder.id,
            projectId: assignment.projectId,
            resourceId: resource.id,
            eventType: 'added',
            filePath,
            fileName,
            notes: JSON.stringify({
              folderLabel,
              intendedType: resolvedType,
              typeApplied: resolvedType ?? 'unassigned',
              tagsApplied: assignment.defaultTags,
              projectId: assignment.projectId,
              ruleTier,
              groupId,
            }),
          })

          getMainWindow()?.webContents.send('watcher:fileAdded', {
            folderId: folder.id,
            projectId: assignment.projectId,
            resourceId: resource.id,
            fileName,
            filePath,
            extension: ext,
            type: resolvedType ?? 'unassigned',
          })

          console.log(`[Watcher] Auto-created resource ${resource.id} for ${fileName} in project ${assignment.projectId}`)
        }
      } catch (err) {
        console.error(`[Watcher] Error handling add for ${filePath}:`, err)
      }
    }))

    // Detect when the watched root folder itself is moved on disk (Windows NTFS only)
    let folderMoveHandled = false
    watcher.on('unlinkDir', (dirPath) => runWithOrigin('watcher', () => {
      if (folderMoveHandled) return
      const normalDir = dirPath.replace(/\\/g, '/')
      const normalRoot = folder.path.replace(/\\/g, '/')
      if (normalDir !== normalRoot) return
      if (!folder.folderFileId) return

      folderMoveHandled = true
      const drive = folder.path.charAt(0).toUpperCase()
      const newPath = findFileByFileId(folder.folderFileId, drive)
      if (!newPath || newPath.replace(/\\/g, '/') === normalRoot) { folderMoveHandled = false; return }

      console.log(`[Watcher] Root folder moved: "${folder.path}" → "${newPath}"`)
      // Liveness comes from the watchFolder updated emit (watcher-entities
      // rollout step); the old 'watcher:folderMoved' send was a dead channel
      // (never exposed in preload) and is deleted per design §8.
      updateWatchFolder(folder.id, { path: newPath })
      setTimeout(() => { folderMoveHandled = false; watcherService.restartFolder(folder.id) }, 1500)
    }))

    this.watchers.set(folder.id, watcher)
  }
}

export const watcherService = new WatcherService()
