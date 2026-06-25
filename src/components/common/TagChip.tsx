import React from 'react'

interface TagChipProps {
  name: string
  /** Optional accent color (e.g. a project's color). Defaults to neutral gray. */
  color?: string
  /** When provided, renders a gray × button (red on hover) after the name. */
  onRemove?: (e: React.MouseEvent) => void
  /** Prefix character. Defaults to '#'. Pass '' to suppress. */
  prefix?: string
  /** When provided, clicking the chip body (not the X) fires this. */
  onClick?: (e: React.MouseEvent) => void
  title?: string
  className?: string
}

export function TagChip({
  name,
  color,
  onRemove,
  prefix = '#',
  onClick,
  title,
  className = '',
}: TagChipProps) {
  const bg = color ? `${color}1A` : 'var(--clr-bg-elevated)'
  const bd = color ? `1px solid ${color}55` : '1px solid var(--clr-border-faint)'
  // 11px chip text: mix the accent into the skin's primary text so the hue
  // reads while contrast stays ≥7:1 on the tint (per-skin --chip-text-mix)
  const fg = color
    ? `color-mix(in srgb, ${color} var(--chip-text-mix, 30%), var(--clr-text-primary))`
    : 'var(--clr-text-micro)'

  return (
    <span
      onClick={onClick}
      title={title}
      className={`inline-flex items-center gap-1 text-micro px-1.5 py-0.5 flex-shrink-0 select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
      style={{
        color: fg,
        backgroundColor: bg,
        border: bd,
        borderRadius: 'var(--border-radius-sm)',
      }}
    >
      <span>
        {prefix}
        {name}
      </span>
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onRemove(e)
          }}
          aria-label="Remove tag"
          tabIndex={-1}
          className="ml-0.5 leading-none text-micro text-gray-500 hover:text-red-400 transition-colors"
        >
          ×
        </button>
      )}
    </span>
  )
}
