import React from 'react'
import type { WatchFolder, Project, ProjectWatchFolder } from '../../types'
import { usePreservedScroll } from '../../hooks/usePreservedPageState'
import { PlusIcon } from '../common/Icon'
import { ProjectChip } from '../projects/ProjectCard'
import { useContextMenu, ContextMenu } from '../common/ContextMenu'
import { watcherStatus } from '../../utils/watcherSummary'

const STATUS_DOT = {
  active: { color: 'var(--clr-status-active)', title: 'Active' },
  paused: { color: 'var(--clr-text-dim)', title: 'Paused' },
  inert: { color: 'var(--clr-accent-warn)', title: 'Active but no projects assigned — does nothing' },
} as const

interface Props {
  folders: WatchFolder[]
  projects: Project[]
  allAssignments: ProjectWatchFolder[]
  selectedId: string | null
  loading?: boolean
  onSelect: (id: string) => void
  onAdd: () => void
  onDeleteRequest: (id: string) => void
  onToggleEnable: (folder: WatchFolder) => void
}

function folderLabel(folder: WatchFolder): string {
  if (folder.label) return folder.label
  const parts = folder.path.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || folder.path
}

const MAX_PROJECT_CHIPS = 3

export function WatcherFolderList({
  folders, projects, allAssignments,
  selectedId, loading, onSelect, onAdd, onDeleteRequest, onToggleEnable,
}: Props) {
  const { openMenu, menuNode } = useContextMenu()
  const scroll = usePreservedScroll<HTMLDivElement>('watcher:folderListScroll', !loading && folders.length > 0)

  function handleContextMenu(e: React.MouseEvent, folder: WatchFolder) {
    openMenu(e, [
      { kind: 'action', label: 'Edit watcher', onClick: () => onSelect(folder.id) },
      { kind: 'action', label: folder.enabled ? 'Pause' : 'Resume', onClick: () => onToggleEnable(folder) },
      { kind: 'separator' },
      { kind: 'action', label: 'Delete watcher', danger: true, onClick: () => onDeleteRequest(folder.id) },
    ])
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div style={{
        padding: '9px 12px 8px', borderBottom: '1px solid var(--clr-border)', flexShrink: 0,
        display: 'flex', flexDirection: 'column', gap: 8,
      }}>
        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--clr-text-micro)', textTransform: 'uppercase', letterSpacing: '.08em' }}>
          Watchers
        </span>
        {/* Primary action — inherits per-skin .btn-primary styling (filled on
            most skins, ghost-with-accent-text on Terminal Pro) */}
        <button
          onClick={onAdd}
          className="btn-primary w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium"
          style={{ borderRadius: 'var(--border-radius-md)' }}
        >
          <PlusIcon size={12} />
          Add watcher
        </button>
      </div>

      {/* Cards */}
      <div ref={scroll.ref} onScroll={scroll.onScroll} style={{ flex: 1, overflowY: 'auto' }}>
        {loading && (
          <div className="px-3 py-2 flex flex-col gap-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-[72px] rounded bg-gray-700/30 animate-pulse" />
            ))}
          </div>
        )}

        {!loading && folders.length === 0 && (
          <div className="px-4 py-8 text-center">
            <p className="text-xs text-gray-300 italic mb-2">No watchers configured.</p>
            <button onClick={onAdd} className="text-xs text-blue-500 hover:text-blue-400 underline">
              Add your first watcher
            </button>
          </div>
        )}

        {!loading && folders.map((folder) => {
          const isSelected = folder.id === selectedId
          const label = folderLabel(folder)
          const folderAssignments = allAssignments.filter((a) => a.folderId === folder.id)
          const assignedProjects = folderAssignments
            .map((a) => projects.find((p) => p.id === a.projectId))
            .filter(Boolean) as Project[]

          const visibleProjects = assignedProjects.slice(0, MAX_PROJECT_CHIPS)
          const overflowCount = assignedProjects.length - MAX_PROJECT_CHIPS
          const dot = STATUS_DOT[watcherStatus(folder, folderAssignments)]

          return (
            <div
              key={folder.id}
              className={`group cursor-pointer border-b border-gray-700/[.35] ${isSelected ? 'bg-[var(--clr-selected-bg)] text-gray-100' : 'hover:bg-gray-700/20'}`}
              role="button"
              tabIndex={0}
              style={{
                padding: '9px 10px 8px 0',
                paddingLeft: 9,
                borderLeft: '3px solid transparent',
              }}
              onClick={() => onSelect(folder.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(folder.id) } }}
              onContextMenu={(e) => handleContextMenu(e, folder)}
            >
              {/* Row 1: status dot + name */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                <span
                  style={{
                    width: 8, height: 8, borderRadius: '50%', flexShrink: 0, display: 'inline-block',
                    backgroundColor: dot.color,
                  }}
                  title={dot.title}
                />
                <span style={{
                  fontSize: 12, fontWeight: 600, color: 'var(--clr-text-primary)',
                  flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {label}
                </span>
              </div>

              {/* Row 2: path */}
              <div
                style={{
                  fontSize: 10, color: 'var(--clr-text-micro)',
                  fontFamily: "'Consolas','Cascadia Code',monospace",
                  marginLeft: 14, marginBottom: 5,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}
                title={folder.path}
              >
                {folder.path}
              </div>

              {/* Row 3: project chips */}
              {assignedProjects.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginLeft: 14, marginBottom: 4 }}>
                  {visibleProjects.map((project) => (
                    <ProjectChip
                      key={project.id}
                      name={project.name}
                      color={project.color}
                      onClick={(e) => e.stopPropagation()}
                    />
                  ))}
                  {overflowCount > 0 && (
                    <span
                      style={{
                        fontSize: 11, padding: '1px 5px', borderRadius: 3,
                        background: 'var(--clr-bg-inset)', color: 'var(--clr-text-muted)',
                        border: '1px solid var(--clr-border)', cursor: 'default',
                      }}
                      title={assignedProjects.slice(MAX_PROJECT_CHIPS).map((p) => p.name).join(', ')}
                    >
                      +{overflowCount} more
                    </span>
                  )}
                </div>
              ) : (
                <div style={{ fontSize: 11, color: 'var(--clr-text-micro)', fontStyle: 'italic', marginLeft: 14, marginBottom: 4 }}>
                  No projects assigned
                </div>
              )}

              {/* Row 4: extension chips */}
              {folder.extensions.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, marginLeft: 14 }}>
                  {folder.extensions.slice(0, 6).map((ext) => (
                    <span
                      key={ext}
                      style={{
                        fontSize: 11, fontFamily: 'monospace', color: 'var(--clr-text-micro)',
                        background: 'var(--clr-bg-inset)', padding: '0 4px', borderRadius: 2,
                      }}
                    >
                      {ext}
                    </span>
                  ))}
                  {folder.extensions.length > 6 && (
                    <span style={{ fontSize: 11, color: 'var(--clr-text-micro)' }}>+{folder.extensions.length - 6}</span>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {menuNode}
    </div>
  )
}
