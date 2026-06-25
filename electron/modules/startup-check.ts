import fs from 'fs'
import {
  getFileResourcesNotMissing,
  markResourceMissing,
  updateResourcePath,
  getFileResourcesForBackfill,
  setResourceFileId,
  getAllStoredPaths,
  registerPath,
  movePathFileIdRecord,
} from './database'
import { findFileByFileId, getFileId } from './fileId'
import { runWithOrigin } from './dataBus'

export function checkMissingFiles(): void {
  runWithOrigin('startup', () => {
    const files = getFileResourcesNotMissing()
    for (const { id, content, fileId } of files) {
      if (!fs.existsSync(content)) {
        if (fileId) {
          const drive = content.charAt(0).toUpperCase()
          const newPath = findFileByFileId(fileId, drive)
          if (newPath && fs.existsSync(newPath)) {
            updateResourcePath(id, newPath)
            movePathFileIdRecord(id, content, newPath)
            continue
          }
        }
        markResourceMissing(id, true)
      }
    }
  })
}

export function backfillFileIds(): void {
  runWithOrigin('startup', () => {
    // 1. Backfill resources.file_id for file-type resources
    const resources = getFileResourcesForBackfill()
    console.log(`[FileID] Backfill: found ${resources.length} file resources with empty file_id`)
    for (const { id, content } of resources) {
      const fileId = getFileId(content)
      console.log(`[FileID] Backfill: resource=${id}, path="${content}", got fileId=${fileId ?? '(null)'}`)
      if (fileId) setResourceFileId(id, fileId)
    }

    // 2. Register ALL stored path fields in path_file_ids (idempotent upsert)
    const storedPaths = getAllStoredPaths()
    console.log(`[FileID] Backfill: registering ${storedPaths.length} stored paths in path_file_ids`)
    for (const sp of storedPaths) {
      let fieldRef: string
      if (sp.field === 'content') {
        fieldRef = 'content'
      } else if (sp.field === 'extra') {
        fieldRef = sp.nsKey ?? ''
      } else {
        // linked_path
        fieldRef = `linked:${sp.linkedPathsKey ?? ''}`
      }
      if (fieldRef) registerPath(sp.resourceId, fieldRef, sp.path)
    }
  })
}
