import { api } from '../utils/ipc'
import { usePreservedFetch } from './usePreservedPageState'
import type { MultiResourceTagStats } from '../types'

export function useMultiTagStats(tagIds: string[]): MultiResourceTagStats | null {
  const key = tagIds.join(',')
  return usePreservedFetch(
    tagIds.length >= 2 ? `allTags:multiStats:${key}` : null,
    () => api.getMultiResourceTagStats(tagIds),
    { resources: [], projects: [] },
    ['tag', 'resource'],
  )
}
