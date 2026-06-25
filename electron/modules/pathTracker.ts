import chokidar, { FSWatcher } from 'chokidar'
import path from 'path'
import { findFileByFileId } from './fileId'
import { runWithOrigin } from './dataBus'
import {
  getAllPathFileIds,
  getPathFileIdsByPath,
  registerPath,
  unregisterPath,
  movePathFileIdRecord,
  updatePathByFieldRef,
  markPathMissingByFieldRef,
  type PathFileIdRecord,
} from './database'
import type { ResourceTypeDefinition } from '../../src/types/index'

const MOVE_WINDOW_MS = 2000

// ---------------------------------------------------------------------------
// Helper: extract all path field values from a resource, with their fieldRefs.
// Used by IPC handlers to register new paths after create/update.
// ---------------------------------------------------------------------------

export interface ResourcePathEntry {
  fieldRef: string
  path: string
}

export function extractPathsFromResource(
  content: string,
  extra: Record<string, string>,
  typeDef: ResourceTypeDefinition | undefined,
): ResourcePathEntry[] {
  if (!typeDef) return []
  const entries: ResourcePathEntry[] = []

  for (const field of typeDef.fields) {
    if (field.type !== 'path') continue
    if (field.key === 'content') {
      if (content) entries.push({ fieldRef: 'content', path: content })
    } else {
      const nsKey = `${typeDef.id}__${field.key}`
      const v = extra[nsKey] ?? extra[field.key]
      if (v) entries.push({ fieldRef: nsKey, path: v })
    }
  }

  // Linked paths
  const linkedKey = `${typeDef.id}__linked_paths`
  const actualKey =
    extra[linkedKey] !== undefined
      ? linkedKey
      : extra['linked_paths'] !== undefined
        ? 'linked_paths'
        : null
  if (actualKey) {
    try {
      const lps = JSON.parse(extra[actualKey]) as Array<{ path: string; missing?: boolean }>
      for (const lp of lps) {
        if (!lp.missing && lp.path) {
          entries.push({ fieldRef: `linked:${actualKey}`, path: lp.path })
        }
      }
    } catch { /* ignore */ }
  }

  return entries
}

// ---------------------------------------------------------------------------
// PathTrackerService
// ---------------------------------------------------------------------------

class PathTrackerService {
  private watcher: FSWatcher | null = null
  // Reference count per directory
  private dirRefCount = new Map<string, number>()
  // Key: basename, value: records + timestamp
  private recentUnlinks = new Map<string, { time: number; records: PathFileIdRecord[] }>()

  init(): void {
    const allPaths = getAllPathFileIds()
    if (allPaths.length === 0) {
      console.log('[PathTracker] No registered paths — watcher not started')
      return
    }

    for (const { path: p } of allPaths) {
      const dir = path.dirname(p)
      this.dirRefCount.set(dir, (this.dirRefCount.get(dir) ?? 0) + 1)
    }

    const dirs = [...this.dirRefCount.keys()]
    console.log(`[PathTracker] Starting watcher on ${dirs.length} directories (${allPaths.length} registered paths)`)

    this.watcher = chokidar.watch(dirs, {
      persistent: true,
      ignoreInitial: true,
      depth: 0,
    })

    this.watcher.on('unlink', (filePath) => this.onPathRemoved(filePath))
    this.watcher.on('unlinkDir', (dirPath) => this.onPathRemoved(dirPath))
    this.watcher.on('add', (filePath) => this.onPathAdded(filePath))
    this.watcher.on('addDir', (dirPath) => this.onPathAdded(dirPath))
    this.watcher.on('error', (err) => console.error('[PathTracker] Watcher error:', err))
  }

  // Register a new path and add its parent directory to the watcher.
  addPath(resourceId: string, fieldRef: string, filePath: string): void {
    if (!filePath) return
    registerPath(resourceId, fieldRef, filePath)
    this.addDirToWatcher(path.dirname(filePath))
  }

  // Unregister a path and remove its parent directory from the watcher if unused.
  removePath(resourceId: string, filePath: string): void {
    if (!filePath) return
    unregisterPath(resourceId, filePath)
    this.removeDirFromWatcher(path.dirname(filePath))
  }

  stop(): void {
    if (this.watcher) {
      this.watcher.close().catch(() => { })
      this.watcher = null
    }
    this.dirRefCount.clear()
    this.recentUnlinks.clear()
  }

  // Awaitable teardown: release every OS watch handle before a caller mutates a
  // watched directory on disk. Unlike stop(), the close() is awaited so Windows
  // has actually dropped the handle — otherwise a removed dir lingers in
  // "delete pending" limbo and a later recreation fails (EPERM/EIO).
  async suspend(): Promise<void> {
    if (this.watcher) {
      const w = this.watcher
      this.watcher = null
      await w.close().catch(() => { })
    }
    this.dirRefCount.clear()
    this.recentUnlinks.clear()
  }

  // Rebuild the watcher from the paths currently registered in the DB.
  resume(): void {
    this.init()
  }

  private addDirToWatcher(dir: string): void {
    const count = this.dirRefCount.get(dir) ?? 0
    this.dirRefCount.set(dir, count + 1)
    if (count === 0 && this.watcher) {
      console.log(`[PathTracker] Watching new directory: ${dir}`)
      this.watcher.add(dir)
    }
  }

  private removeDirFromWatcher(dir: string): void {
    const count = this.dirRefCount.get(dir) ?? 0
    if (count <= 1) {
      this.dirRefCount.delete(dir)
      if (this.watcher) {
        console.log(`[PathTracker] Unwatching directory: ${dir}`)
        this.watcher.unwatch(dir)
      }
    } else {
      this.dirRefCount.set(dir, count - 1)
    }
  }

  private onPathRemoved(filePath: string): void {
    const records = getPathFileIdsByPath(filePath)
    if (records.length === 0) return

    const fileName = path.basename(filePath)
    console.log(`[PathTracker] Removed: ${filePath} (${records.length} registration(s))`)

    const existing = this.recentUnlinks.get(fileName)
    const merged = existing ? [...existing.records, ...records] : records
    this.recentUnlinks.set(fileName, { time: Date.now(), records: merged })

    // Renderers learn about these via the 'resource updated' data events the
    // path-update DB functions emit (the old 'paths:updated' channel is gone)
    setTimeout(() => runWithOrigin('pathTracker', () => {
      const entry = this.recentUnlinks.get(fileName)
      if (!entry) return
      this.recentUnlinks.delete(fileName)

      for (const record of entry.records) {
        const drive = filePath.charAt(0).toUpperCase()
        console.log(`[PathTracker] NTFS recovery attempt: resource=${record.resourceId}, fileId=${record.fileId}, drive=${drive}`)
        const newPath = findFileByFileId(record.fileId, drive)
        console.log(`[PathTracker] NTFS recovery result: ${newPath ?? '(not found)'}`)

        if (newPath) {
          updatePathByFieldRef(record.resourceId, record.fieldRef, record.path, newPath)
          movePathFileIdRecord(record.resourceId, record.path, newPath)
          this.removeDirFromWatcher(path.dirname(record.path))
          this.addDirToWatcher(path.dirname(newPath))
        } else {
          markPathMissingByFieldRef(record.resourceId, record.fieldRef, record.path)
        }
      }
    }), MOVE_WINDOW_MS)
  }

  private onPathAdded(filePath: string): void {
    const fileName = path.basename(filePath)
    const entry = this.recentUnlinks.get(fileName)
    if (!entry || Date.now() - entry.time >= MOVE_WINDOW_MS) return

    this.recentUnlinks.delete(fileName)

    console.log(`[PathTracker] Add matches recent unlink: ${filePath} (${entry.records.length} record(s))`)

    runWithOrigin('pathTracker', () => {
      for (const record of entry.records) {
        updatePathByFieldRef(record.resourceId, record.fieldRef, record.path, filePath)
        movePathFileIdRecord(record.resourceId, record.path, filePath)
        this.removeDirFromWatcher(path.dirname(record.path))
        this.addDirToWatcher(path.dirname(filePath))
      }
    })
  }
}

export const pathTrackerService = new PathTrackerService()
