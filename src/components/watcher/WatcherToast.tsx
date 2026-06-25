import React, { useState } from 'react'
import { FileIcon, FolderIcon, AlertTriangleIcon, XIcon } from '../common/Icon'

export interface WatcherToastItem {
  id: string
  resourceId?: string
  eventType: 'added' | 'moved' | 'missing'
  fileName: string
  typeName: string
  projectName: string
  duration: number
  entryDelay: number
}

interface Props {
  item: WatcherToastItem
  onDismiss: () => void
  onClick: () => void
}

const ICON_COLOR: Record<WatcherToastItem['eventType'], string> = {
  added:   'var(--clr-status-active)',
  moved:   'var(--clr-accent-info)',
  missing: 'var(--clr-accent-warn)',
}

function ToastIcon({ eventType }: { eventType: WatcherToastItem['eventType'] }) {
  const color = ICON_COLOR[eventType]
  if (eventType === 'added')   return <FileIcon size={14} color={color} />
  if (eventType === 'moved')   return <FolderIcon size={14} color={color} />
  return <AlertTriangleIcon size={14} color={color} />
}

const BAR_COLOR: Record<WatcherToastItem['eventType'], string> = {
  added:   'var(--clr-type-default)',
  moved:   'var(--clr-accent-info)',
  missing: 'var(--clr-accent-warn)',
}

const BORDER_COLOR: Record<WatcherToastItem['eventType'], string> = {
  added:   'var(--clr-border)',
  moved:   'color-mix(in srgb, var(--clr-accent-info) 30%, transparent)',
  missing: 'color-mix(in srgb, var(--clr-accent-warn) 35%, transparent)',
}

export function WatcherToast({ item, onDismiss, onClick }: Props) {
  const [hovered, setHovered] = useState(false)
  const [animKey, setAnimKey] = useState(0)

  function handleMouseLeave() {
    setHovered(false)
    setAnimKey((k) => k + 1)
  }

  let line2 = ''
  if (item.eventType === 'added')   line2 = `${item.typeName} · ${item.projectName}`
  else if (item.eventType === 'moved') line2 = `moved · ${item.projectName}`
  else line2 = `file missing · ${item.projectName}`

  const barDelay = animKey === 0 ? item.entryDelay : 0

  return (
    <div
      className="w-[320px] flex flex-col overflow-hidden select-none"
      style={{
        backgroundColor: 'var(--clr-bg-surface)',
        border: `1px solid ${BORDER_COLOR[item.eventType]}`,
        borderRadius: 'var(--border-radius-md)',
        animation: `notification-enter 200ms ease ${item.entryDelay}ms both`,
        cursor: 'pointer',
      }}
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={handleMouseLeave}
    >
      <div className="flex items-start gap-2 px-3 py-2">
        <span className="flex-shrink-0 mt-0.5"><ToastIcon eventType={item.eventType} /></span>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-medium text-gray-100 truncate">{item.fileName}</div>
          <div className="text-micro text-gray-400 truncate mt-0.5">{line2}</div>
        </div>
        <button
          onClick={(e) => { e.stopPropagation(); onDismiss() }}
          className="flex-shrink-0 text-gray-600 hover:text-gray-400 leading-none ml-1 p-0.5"
          title="Dismiss"
        >
          <XIcon size={10} />
        </button>
      </div>
      <div
        key={`${item.id}-bar-${animKey}`}
        style={{
          height: 3,
          width: '100%',
          flexShrink: 0,
          animationName: 'notification-timer',
          animationDuration: `${item.duration}ms`,
          animationTimingFunction: 'linear',
          animationFillMode: 'forwards',
          animationPlayState: hovered ? 'paused' : 'running',
          animationDelay: `${barDelay}ms`,
          backgroundColor: BAR_COLOR[item.eventType],
        }}
        onAnimationEnd={onDismiss}
      />
    </div>
  )
}
