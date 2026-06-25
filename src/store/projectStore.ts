import { create } from 'zustand'
import { api } from '../utils/ipc'
import { registerEntityHandler, registerRehydrate, fetchWithRaceGuard } from '../utils/dataEvents'
import type { DataChange } from '../types/dataEvents'
import type { Project, CreateProjectInput, UpdateProjectInput } from '../types'

interface ProjectStore {
  projects: Project[]
  fetchProjects: () => Promise<void>
  createProject: (data: CreateProjectInput) => Promise<Project>
  updateProject: (id: string, data: UpdateProjectInput) => Promise<Project>
  deleteProject: (id: string) => Promise<void>
  removeFromStore: (id: string) => void
  patchProject: (project: Project) => void
  toggleProjectFavourite: (id: string) => Promise<Project>
  reorderProjectsInGroup: (projectIds: string[]) => Promise<void>
}

export const useProjectStore = create<ProjectStore>((set) => ({
  projects: [],
  fetchProjects: async () => {
    const projects = await api.getProjects()
    set({ projects })
  },
  createProject: async (data) => {
    const project = await api.createProject(data)
    set((s) => ({ projects: [...s.projects, project].sort((a, b) => a.name.localeCompare(b.name)) }))
    return project
  },
  updateProject: async (id, data) => {
    const project = await api.updateProject(id, data)
    set((s) => ({
      projects: s.projects.map((p) => (p.id === id ? project : p)),
    }))
    return project
  },
  deleteProject: async (id) => {
    await api.deleteProject(id)
    set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }))
  },

  removeFromStore: (id) => {
    set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }))
  },

  patchProject: (project) => {
    set((s) => ({ projects: s.projects.map((p) => (p.id === project.id ? project : p)) }))
  },

  toggleProjectFavourite: async (id) => {
    const project = await api.toggleProjectFavourite(id)
    set((s) => ({ projects: s.projects.map((p) => (p.id === id ? project : p)) }))
    return project
  },

  reorderProjectsInGroup: async (projectIds) => {
    set((s) => {
      const idSet = new Set(projectIds)
      // Collect the array slots that belong to this group (preserves all other groups' order)
      const slots: number[] = []
      s.projects.forEach((p, i) => { if (idSet.has(p.id)) slots.push(i) })
      // Put the group's projects into those slots in the requested order
      const ordered = projectIds.map((id) => s.projects.find((p) => p.id === id)!)
      const result = [...s.projects]
      slots.forEach((slot, i) => { result[slot] = ordered[i] })
      return { projects: result }
    })
    await api.reorderProjectsInGroup(projectIds)
  },
}))

function refetchProjects(): void {
  void fetchWithRaceGuard(
    ['project'],
    () => api.getProjects(),
    (projects) => useProjectStore.setState({ projects }),
  )
}

// Live updates: record payloads patch in place; ids-only updates (reorder,
// group rename/delete rewriting group_name, setProjectTags) refetch the list.
registerEntityHandler('project', (change: DataChange) => {
  if (change.bulk || (change.op !== 'deleted' && !change.records)) {
    refetchProjects()
    return
  }
  useProjectStore.setState((s) => {
    if (change.op === 'deleted') {
      const ids = new Set(change.ids ?? [])
      return { projects: s.projects.filter((p) => !ids.has(p.id)) }
    }
    const records = change.records as Project[]
    let projects = s.projects
    for (const rec of records) {
      projects = projects.some((p) => p.id === rec.id)
        ? projects.map((p) => (p.id === rec.id ? { ...p, ...rec } : p))
        : [...projects, rec].sort((a, b) => a.name.localeCompare(b.name))
    }
    return { projects }
  })
})
registerRehydrate(refetchProjects)
