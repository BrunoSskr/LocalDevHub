import React, { useState } from 'react'
import { StarIcon } from '../common/Icon'
import type { Project } from '../../types'

function FilePlusIcon({ size = 28, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
      <path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v4" />
      <path d="M12 19h6" />
      <path d="M15 16v6" />
    </svg>
  )
}

export function ProjectChip({ name, color, onClick }: { name: string; color: string; onClick: (e: React.MouseEvent) => void }) {
  const [hovered, setHovered] = useState(false)
  return (
    <div
      role="button"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="inline-flex items-center gap-1 px-1.5 py-0.5 flex-shrink-0 cursor-pointer"
      style={{
        backgroundColor: hovered ? `${color}33` : `${color}1A`,
        border: `1px solid ${color}50`,
        borderRadius: 'var(--border-radius-sm)',
        transition: 'background-color 100ms ease',
      }}
    >
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
      <span className="text-micro max-w-[90px] truncate" style={{ color }}>
        {name}
      </span>
    </div>
  )
}

export function GroupChip({ name, onClick }: { name: string; onClick: (e: React.MouseEvent) => void }) {
  const [hovered, setHovered] = useState(false)
  return (
    <div
      role="button"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="inline-flex items-center gap-1 px-1.5 py-0.5 flex-shrink-0 cursor-pointer"
      style={{
        backgroundColor: hovered ? 'color-mix(in srgb, var(--c-group) 20%, transparent)' : 'color-mix(in srgb, var(--c-group) 8%, transparent)',
        border: '1px solid color-mix(in srgb, var(--c-group) 45%, transparent)',
        borderRadius: 'var(--border-radius-sm)',
        transition: 'background-color 100ms ease',
      }}
    >
      <span className="text-micro max-w-[90px] truncate" style={{ color: 'color-mix(in srgb, var(--c-group) var(--chip-text-mix, 30%), var(--clr-text-primary))' }}>
        {name}
      </span>
    </div>
  )
}

interface ProjectCardProps {
  project: Project
  onNavigate: () => void
  onToggleFavourite: (e: React.MouseEvent) => void
  onContextMenu: (e: React.MouseEvent) => void
  onGroupClick?: (e: React.MouseEvent) => void
  isFileDragTarget?: boolean
  onFileDragEnter?: (e: React.DragEvent) => void
  onFileDragLeave?: (e: React.DragEvent) => void
  onFileDragOver?: (e: React.DragEvent) => void
  onFileDrop?: (e: React.DragEvent) => void
}

export function ProjectCard({
  project,
  onNavigate,
  onToggleFavourite,
  onContextMenu,
  onGroupClick,
  isFileDragTarget,
  onFileDragEnter,
  onFileDragLeave,
  onFileDragOver,
  onFileDrop,
}: ProjectCardProps) {
  const [hovered, setHovered] = useState(false)
  const tags = project.projectTags ?? []
  const visibleTags = tags.slice(0, 3)
  const extraTags = tags.length - visibleTags.length
  // Reserve space at bottom for group chip when present
  const bottomPad = project.groupName ? 28 : 8

  return (
    <div
      onClick={onNavigate}
      onContextMenu={(e) => { e.preventDefault(); onContextMenu(e) }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDragEnter={onFileDragEnter}
      onDragLeave={onFileDragLeave}
      onDragOver={onFileDragOver}
      onDrop={onFileDrop}
      style={{
        width: 200,
        flexShrink: 0,
        position: 'relative',
        borderLeft: `3px solid ${project.color}`,
        borderTop: `1px solid ${project.color}33`,
        borderRight: `1px solid ${project.color}33`,
        borderBottom: `1px solid ${project.color}33`,
        backgroundColor: hovered ? `${project.color}1A` : `${project.color}0D`,
        borderRadius: 0,
        cursor: 'pointer',
        userSelect: 'none',
        transition: 'background-color 120ms ease',
        paddingBottom: bottomPad,
      }}
    >
      {/* Header row */}
      <div className="flex items-center gap-1.5 px-2 pt-2 pb-1.5">
        <span
          className="w-2 h-2 rounded-full flex-shrink-0"
          style={{ backgroundColor: project.color }}
        />
        <span className="flex-1 text-xs font-medium text-gray-100 truncate">{project.name}</span>
        <button
          onClick={(e) => { e.stopPropagation(); onToggleFavourite(e) }}
          title={project.isFavourite ? 'Remove from favourites' : 'Add to favourites'}
          className="flex-shrink-0 leading-none hover:opacity-80 transition-none p-0.5"
          style={{ color: project.isFavourite ? 'var(--clr-accent-star)' : 'var(--clr-text-dim)' }}
        >
          <StarIcon size={12} filled={project.isFavourite} />
        </button>
      </div>

      <div className="h-px mx-2 bg-gray-700/60" />

      {/* Description */}
      <div className="px-2 py-1.5">
        {project.description ? (
          <p className="text-xs text-gray-400 line-clamp-2 leading-snug">{project.description}</p>
        ) : (
          <p className="text-xs text-gray-400 italic">No description</p>
        )}
      </div>

      {/* Project tags */}
      {tags.length > 0 && (
        <div className="flex items-center gap-1 px-2 pb-1 flex-wrap">
          {visibleTags.map((tag) => (
            <span
              key={tag}
              className="text-micro px-1 py-px"
              style={{
                color: project.color,
                backgroundColor: `${project.color}1A`,
                border: `1px solid ${project.color}55`,
                borderRadius: 'var(--border-radius-sm)',
              }}
            >
              #{tag}
            </span>
          ))}
          {extraTags > 0 && (
            <span className="text-micro text-gray-500">+{extraTags}</span>
          )}
        </div>
      )}

      {/* Group chip — absolutely positioned at bottom-right, consistent across all cards */}
      {project.groupName && (
        <div
          style={{
            position: 'absolute',
            bottom: 6,
            right: 8,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {onGroupClick ? (
            <GroupChip
              name={project.groupName}
              onClick={onGroupClick}
            />
          ) : (
            <span className="text-micro text-gray-500">{project.groupName}</span>
          )}
        </div>
      )}

      {/* File drop overlay */}
      {isFileDragTarget && (
        <div
          className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center gap-2"
          style={{
            backgroundColor: `${project.color}20`,
            border: `2px solid ${project.color}`,
          }}
        >
          <FilePlusIcon size={22} color={project.color} />
          <p className="text-micro font-semibold text-center px-2" style={{ color: project.color }}>
            Drop files to add
          </p>
        </div>
      )}
    </div>
  )
}
