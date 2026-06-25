import React from 'react'
import { KeyboardIcon } from './Icon'

interface BannerStat {
  label: string
  value: string | number
}

interface PageBannerProps {
  /** Icon rendered to the left of the title. */
  icon?: React.ReactNode
  title: string
  /** Inline summary text next to the title. If omitted but `stats` is set, computed from stats. */
  summary?: string
  /** Stats rendered into the summary line as "value label · value label". */
  stats?: BannerStat[]
  /** Tag chips rendered after the summary. */
  tags?: string[]
  /** When true, the center column shows the searchSlot; otherwise the hint. */
  searchActive?: boolean
  /** Search element (typically <ProjectSearchBar />) rendered when searchActive is true. */
  searchSlot?: React.ReactNode
  /** Hint text shown in the center when not searching. */
  searchHint?: string
  /** Right-aligned content (action buttons). */
  actions?: React.ReactNode
}

export function PageBanner({
  icon,
  title,
  summary,
  stats,
  tags,
  searchActive,
  searchSlot,
  searchHint,
  actions,
}: PageBannerProps) {
  const computedSummary = summary ?? (stats && stats.length > 0
    ? stats.map((s) => `${s.value} ${s.label}`).join(' · ')
    : undefined)

  const hasSearch = !!searchSlot

  return (
    <div
      className="devhub-page-banner px-5 py-3 border-b border-gray-700 flex-shrink-0 grid items-center gap-3"
      style={{ gridTemplateColumns: '1fr auto 1fr', minHeight: '54px' }}
    >
      <div
        className={`flex items-center gap-2 min-w-0 transition-opacity duration-150 ${searchActive ? 'opacity-40' : ''}`}
      >
        {icon}
        <h1 className="text-base font-bold text-gray-100 leading-tight tracking-tight">{title}</h1>
        {computedSummary && (
          <span className="text-xs text-gray-500 ml-2 truncate">{computedSummary}</span>
        )}
        {tags && tags.length > 0 && tags.map((t) => (
          <span
            key={t}
            className="text-micro px-1.5 py-0.5 text-blue-300 bg-blue-900/30 border border-blue-700/50 select-none flex-shrink-0"
            style={{ borderRadius: 'var(--border-radius-sm)' }}
          >
            #{t}
          </span>
        ))}
      </div>

      <div className="flex justify-center">
        {hasSearch && searchActive ? (
          <div className="w-full max-w-96">{searchSlot}</div>
        ) : hasSearch ? (
          <span
            className="inline-flex items-center gap-1.5 px-2 py-1 text-xs text-gray-400"
            title="Type to search · Ctrl+V to paste · Esc to close"
          >
            <KeyboardIcon size={12} />
            <span>{searchHint ?? 'type to search'}</span>
          </span>
        ) : null}
      </div>

      <div
        className={`flex justify-end transition-opacity duration-150 ${searchActive ? 'opacity-40' : ''}`}
      >
        {actions}
      </div>
    </div>
  )
}
