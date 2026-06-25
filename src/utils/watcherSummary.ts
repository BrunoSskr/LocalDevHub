import type { WatchFolder, ProjectWatchFolder, Project } from '../types'

// ── Status ──────────────────────────────────────────────────────────────────

export type WatcherStatus = 'active' | 'paused' | 'inert'

/** A watcher with no enabled project assignments detects files but does nothing with them. */
export function watcherStatus(folder: WatchFolder, assignments: ProjectWatchFolder[]): WatcherStatus {
  if (!folder.enabled) return 'paused'
  if (!assignments.some((a) => a.enabled)) return 'inert'
  return 'active'
}

// ── Plain-language summary sentence ─────────────────────────────────────────

export function folderDisplayLabel(folder: WatchFolder): string {
  if (folder.label) return folder.label
  const parts = folder.path.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || folder.path
}

export interface SummarySegment {
  text: string
  emphasis?: boolean
}

function joinNames(names: string[], max: number): string {
  if (names.length <= max) {
    if (names.length === 1) return names[0]
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
  }
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`
}

/**
 * Builds the live summary sentence as segments so the UI can bold the
 * emphasised parts. Deliberately summarizes rather than enumerating —
 * per-project overrides are referenced generically.
 */
export function buildWatcherSummary(
  folder: WatchFolder,
  assignments: ProjectWatchFolder[],
  projects: Project[],
  typeIdToName: Record<string, string>,
): SummarySegment[] {
  const segments: SummarySegment[] = []

  segments.push({ text: 'When a file appears in ' })
  segments.push({ text: folderDisplayLabel(folder), emphasis: true })

  if (folder.extensions.length > 0) {
    segments.push({ text: ' matching ' })
    segments.push({
      text: folder.extensions.length > 4
        ? `${folder.extensions.slice(0, 4).join(', ')} +${folder.extensions.length - 4}`
        : folder.extensions.join(', '),
      emphasis: true,
    })
  }

  const watcherRules = Object.keys(folder.extensionTypes).length
  const fallbackName = folder.defaultType ? typeIdToName[folder.defaultType] : null
  if (watcherRules > 0) {
    segments.push({ text: ', classify it by extension' })
    if (fallbackName) {
      segments.push({ text: ' (else ' })
      segments.push({ text: fallbackName, emphasis: true })
      segments.push({ text: ')' })
    }
  } else if (fallbackName) {
    segments.push({ text: ', classify it as ' })
    segments.push({ text: fallbackName, emphasis: true })
  }

  const enabledAssignments = assignments.filter((a) => a.enabled)
  if (enabledAssignments.length === 0) {
    segments.push({ text: ', then do nothing — no projects are assigned.' })
    return segments
  }

  const names = enabledAssignments.map(
    (a) => projects.find((p) => p.id === a.projectId)?.name ?? 'unknown project',
  )
  segments.push({ text: ', then add it to ' })
  segments.push({ text: joinNames(names, 3), emphasis: true })

  const hasOverrides = enabledAssignments.some(
    (a) => a.defaultTags.length > 0 || a.defaultType || Object.keys(a.extensionTypes).length > 0,
  )
  segments.push({ text: hasOverrides ? ' with each project’s own tags and type rules.' : '.' })

  return segments
}
