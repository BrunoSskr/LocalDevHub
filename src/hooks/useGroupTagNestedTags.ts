import { api } from '../utils/ipc'
import { usePreservedFetch } from './usePreservedPageState'
import type { GroupTagNestedTags } from '../types'

export function useGroupTagNestedTags(tagName: string | null): GroupTagNestedTags[] | null {
  return usePreservedFetch(
    tagName ? `allTags:groupTagNested:${tagName}` : null,
    () => api.getTagsForGroupTag(tagName!),
    undefined,
    ['groupTag', 'group', 'projectTag', 'tag'],
  )
}
