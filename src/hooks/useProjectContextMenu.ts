import React from 'react'
import { useContextMenu } from '../components/common/ContextMenu'
import { useProjectStore } from '../store/projectStore'
import { useUIStore } from '../store/uiStore'
import { api } from '../utils/ipc'
import { dispatchAction } from '../utils/contextMenuBus'

export function useProjectContextMenu() {
  const { openMenu, menuNode } = useContextMenu()

  function handleProjectContextMenu(e: React.MouseEvent, projectId: string) {
    const project = useProjectStore.getState().projects.find((p) => p.id === projectId)
    if (!project) return
    openMenu(e, [
      {
        kind: 'action',
        label: 'Rename',
        onClick: () => dispatchAction('sidebar-project:rename', projectId, { name: project.name }),
      },
      { kind: 'separator' },
      {
        kind: 'action',
        label: project.isFavourite ? 'Remove from favourites' : 'Add to favourites',
        onClick: async () => {
          await api.toggleProjectFavourite(projectId)
          const updated = await api.getProjectById(projectId)
          if (updated) useProjectStore.getState().patchProject(updated)
        },
      },
      { kind: 'separator' },
      {
        kind: 'action',
        label: 'Edit project',
        onClick: () => useUIStore.getState().setEditingProject(projectId),
      },
      { kind: 'separator' },
      {
        kind: 'action',
        label: 'Delete project',
        danger: true,
        onClick: () => dispatchAction('confirmDeleteProject', projectId, { name: project.name }),
      },
    ])
  }

  return { handleProjectContextMenu, projectMenuNode: menuNode }
}
