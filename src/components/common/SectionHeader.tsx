import React from 'react'
import { CountBadge, CountBadgeVariant } from './CountBadge'
import { ChevronIcon } from './Icon'

interface SectionHeaderProps {
  label: string
  collapsed: boolean
  count?: number
  badgeVariant?: CountBadgeVariant
  onToggle: () => void
  controlsId?: string
}

export function SectionHeader({ label, collapsed, count, badgeVariant, onToggle, controlsId }: SectionHeaderProps) {
  return (
    <>
      <button
        type="button"
        className="w-full flex items-center gap-2 mb-1 text-left"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-controls={controlsId}
        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
      >
        <span className="text-xs font-semibold text-gray-400 flex-1">{label}</span>
        {count !== undefined && count > 0 && <CountBadge count={count} variant={badgeVariant} />}
        <ChevronIcon size={10} direction={collapsed ? 'right' : 'down'} />
      </button>
      <div className="h-px bg-gray-700/60 mb-2" />
    </>
  )
}
