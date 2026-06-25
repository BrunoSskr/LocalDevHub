import { create } from 'zustand'
import { api } from '../utils/ipc'
import { registerInvalidation, registerRehydrate, fetchWithRaceGuard } from '../utils/dataEvents'
import type {
  ProjectTagCategory,
  ProjectTagEntry,
  GroupTagCategory,
  GroupTagEntry,
} from '../types'

// Shared live project-tag and group-tag catalogs (name-keyed scopes).
// Replaces AllTags' four mount islands plus the allProjectTagNames /
// allGroupTagNames islands in Home, SearchPage, Sidebar, GroupView, GroupHome.
//
// These scopes are signalled with ids-only events (renames are delete+create
// with count carry-over — patching is fiddlier than one trivial GROUP BY
// query), so the refresh strategy is refetch-per-batch rather than patching.

interface LabelTagStore {
  projectTags: ProjectTagEntry[]
  projectCategories: ProjectTagCategory[]
  groupTags: GroupTagEntry[]
  groupCategories: GroupTagCategory[]
  loaded: boolean
  fetchProjectScope: () => Promise<void>
  fetchGroupScope: () => Promise<void>
}

export const useLabelTagStore = create<LabelTagStore>((set) => ({
  projectTags: [],
  projectCategories: [],
  groupTags: [],
  groupCategories: [],
  loaded: false,

  fetchProjectScope: () =>
    fetchWithRaceGuard(
      ['projectTag', 'projectTagCategory', 'project'],
      async () => {
        const [projectTags, projectCategories] = await Promise.all([
          api.getAllProjectTagsWithCategories(),
          api.getAllProjectTagCategories(),
        ])
        return { projectTags, projectCategories }
      },
      (result) => set(result),
    ),

  fetchGroupScope: () =>
    fetchWithRaceGuard(
      ['groupTag', 'groupTagCategory', 'group'],
      async () => {
        const [groupTags, groupCategories] = await Promise.all([
          api.getAllGroupTagsWithCategories(),
          api.getAllGroupTagCategories(),
        ])
        return { groupTags, groupCategories }
      },
      (result) => set(result),
    ),
}))

async function fetchAll(): Promise<void> {
  const s = useLabelTagStore.getState()
  await Promise.all([s.fetchProjectScope(), s.fetchGroupScope()])
  useLabelTagStore.setState({ loaded: true })
}

// Counts ride on projects/groups (GROUP BY project_id/group_id), so project
// and group changes invalidate too (e.g. deleting a project drops its tags)
registerInvalidation(['projectTag', 'projectTagCategory', 'project'], () => {
  void useLabelTagStore.getState().fetchProjectScope()
})
registerInvalidation(['groupTag', 'groupTagCategory', 'group'], () => {
  void useLabelTagStore.getState().fetchGroupScope()
})
registerRehydrate(() => { void fetchAll() })

/** Warm-up helper for isolated mounts (tests, future entry points). */
export function ensureLabelTagsLoaded(): void {
  if (!useLabelTagStore.getState().loaded) void fetchAll()
}
