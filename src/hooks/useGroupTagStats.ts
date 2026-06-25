import { api } from '../utils/ipc'
import { usePreservedFetch } from './usePreservedPageState'
import type { GroupTagStats } from '../types'

export function useGroupTagStats(tagName: string | null): GroupTagStats | null {
  return usePreservedFetch(
    tagName ? `allTags:groupTagStats:${tagName}` : null,
    () => api.getGroupTagStats(tagName!),
    undefined,
    ['groupTag', 'group', 'projectTag', 'tag'],
  )
}
