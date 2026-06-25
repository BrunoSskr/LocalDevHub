import { api } from '../utils/ipc'
import { usePreservedFetch } from './usePreservedPageState'
import type { TagStats } from '../types'

export function useTagStats(tagId: string | null): TagStats | null {
  return usePreservedFetch(
    tagId ? `allTags:tagStats:${tagId}` : null,
    () => api.getTagStatsForTag(tagId!),
    undefined,
    ['tag', 'resource'],
  )
}
