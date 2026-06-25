import { useMemo } from 'react'
import { api } from '../utils/ipc'
import { useProjectStore } from '../store/projectStore'
import { useGroupStore } from '../store/groupStore'
import { usePreservedFetch } from './usePreservedPageState'
import type { Resource, Project } from '../types'

export type { TypeFilter } from '../types'

export interface TypeResources {
  resources: Resource[]
  projects: Project[]
  groups: Array<{ id: string; name: string }>
  projectColorMap: Map<string, string>
}

export function useTypeResources(typeId: string | null): TypeResources | null {
  const allProjects = useProjectStore((s) => s.projects)
  const resources = usePreservedFetch<Resource[]>(
    typeId ? `types:typeResources:${typeId}` : null,
    () => api.search('', { type: typeId! }),
    undefined,
    ['resource', 'resourceType', 'project'],
  )
  const allGroups = useGroupStore((s) => s.groups)

  return useMemo(() => {
    if (resources === null) return null

    const projectIdSet = new Set(resources.map((r) => r.projectId))
    const usedProjects = allProjects.filter((p) => projectIdSet.has(p.id))

    const groupNameMap = new Map(allGroups.map((g) => [g.name, g]))
    const seenGroupIds = new Set<string>()
    const groups: Array<{ id: string; name: string }> = []
    for (const p of usedProjects) {
      if (p.groupName) {
        const g = groupNameMap.get(p.groupName)
        if (g && !seenGroupIds.has(g.id)) {
          seenGroupIds.add(g.id)
          groups.push({ id: g.id, name: g.name })
        }
      }
    }

    const projectColorMap = new Map(allProjects.map((p) => [p.id, p.color]))

    return { resources, projects: usedProjects, groups, projectColorMap }
  }, [resources, allProjects, allGroups])
}
