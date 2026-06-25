import { api } from '../utils/ipc'
import { usePreservedFetch } from './usePreservedPageState'
import type { ProjectTagNestedTags } from '../types'

export function useProjectTagNestedTags(tagName: string | null): ProjectTagNestedTags[] | null {
  return usePreservedFetch(
    tagName ? `allTags:projectTagNested:${tagName}` : null,
    () => api.getResourceTagsForProjectTag(tagName!),
    undefined,
    ['projectTag', 'project', 'tag'],
  )
}
