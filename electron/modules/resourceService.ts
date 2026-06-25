// Resource creation with its full set of side-effects, shared by the IPC layer
// and the tutorial seeder so seeded file cards behave identically to user-created
// ones (path-tracker registration for move/missing detection + auto-tag application).
//
// Extracted verbatim from the `resources:create` IPC handler — see
// docs/onboarding-tutorial-phase1-audit.md §2.
import {
  createResource,
  getResourceById,
  getResourceTypeById,
  getProjectTypeAutoTags,
  getTagsByResource,
  setResourceTags,
} from './database'
import { pathTrackerService, extractPathsFromResource } from './pathTracker'
import type { CreateResourceInput, Resource } from '../../src/types/index'

function applyAutoTags(resourceId: string, newAutoTags: string[]): void {
  if (!newAutoTags.length) return
  const existing = getTagsByResource(resourceId).map((t) => t.name)
  const merged = [...new Set([...existing, ...newAutoTags])]
  if (merged.length !== existing.length) {
    setResourceTags(resourceId, merged)
  }
}

export function createResourceWithSideEffects(data: CreateResourceInput): Resource {
  const resource = createResource(data)
  const typeDef = getResourceTypeById(resource.type) ?? undefined
  const entries = extractPathsFromResource(resource.content, resource.extra, typeDef)
  for (const { fieldRef, path } of entries) {
    pathTrackerService.addPath(resource.id, fieldRef, path)
  }
  const globalAutoTags = typeDef?.autoTags ?? []
  const localAutoTags = getProjectTypeAutoTags(resource.projectId, resource.type)
  const allAutoTags = [...new Set([...globalAutoTags, ...localAutoTags])]
  if (allAutoTags.length) {
    applyAutoTags(resource.id, allAutoTags)
  }
  return getResourceById(resource.id)!
}
