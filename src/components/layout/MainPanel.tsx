import React from 'react'
import { useUIStore } from '../../store/uiStore'
import { Home } from '../../pages/Home'
import { GroupHome } from '../../pages/GroupHome'
import { ProjectPage } from '../../pages/ProjectPage'
import { Settings } from '../../pages/Settings'
import { AllTags } from '../../pages/AllTags'
import { Types } from '../../pages/Types'
import { SearchPage } from '../../pages/SearchPage'
import { WatcherPage } from '../../pages/WatcherPage'

export function MainPanel() {
  const activePage = useUIStore((s) => s.activePage)
  const activeGroupId = useUIStore((s) => s.activeGroupId)

  return (
    <div className="flex-1 overflow-hidden flex flex-col min-w-0">
      {activePage === 'home' && activeGroupId !== null && <GroupHome key={activeGroupId} groupId={activeGroupId} />}
      {activePage === 'home' && activeGroupId === null && <Home />}
      {activePage === 'settings' && <Settings />}
      {activePage === 'allTags' && <AllTags />}
      {activePage === 'types' && <Types />}
      {activePage === 'search' && <SearchPage />}
      {activePage === 'watcher' && <WatcherPage />}
      {typeof activePage === 'object' && activePage.type === 'project' && (
        <ProjectPage projectId={activePage.projectId} />
      )}
    </div>
  )
}
