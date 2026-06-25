import React from 'react'

interface TypeBadgeProps {
  abbreviation: string
  color: string
  className?: string
}

export function TypeBadge({ abbreviation, color, className = '' }: TypeBadgeProps) {
  return (
    <span
      className={`text-micro font-mono font-medium px-1 py-0.5 flex-shrink-0 ${className}`}
      style={{
        backgroundColor: `${color}14`,
        color: `color-mix(in srgb, ${color} var(--chip-text-mix, 30%), var(--clr-text-primary))`,
        borderRadius: 'var(--border-radius-sm)',
      }}
    >
      {abbreviation}
    </span>
  )
}
