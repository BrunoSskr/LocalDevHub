import { api } from '../utils/ipc'
import { usePreservedFetch } from './usePreservedPageState'
import type { ProjectTagStats } from '../types'

export function useProjectTagStats(tagName: string | null): ProjectTagStats | null {
  return usePreservedFetch(
    tagName ? `allTags:projectTagStats:${tagName}` : null,
    () => api.getProjectTagStats(tagName!),
    undefined,
    ['projectTag', 'project', 'tag'],
  )
}
