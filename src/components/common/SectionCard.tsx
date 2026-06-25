import React from 'react'

interface SectionCardProps {
  /** Optional content rendered inside the card, above a hairline divider. */
  header?: React.ReactNode
  /** Row lists that should sit flush to the border (no body padding). */
  flush?: boolean
  /** Hairline dividers between body children (for row lists). */
  divided?: boolean
  className?: string
  style?: React.CSSProperties
  children: React.ReactNode
}

/**
 * The single bordered card/panel surface. Background, border and radius all
 * route through skin tokens (`--clr-bg-surface`, `--clr-border`,
 * `--card-radius`) so every card reads the same across skins and picks up each
 * skin's own corner radius. Keep it restrained — no shadows, gradients or
 * accents here; per-skin elevation idioms live in skins.css.
 */
export function SectionCard({ header, flush = false, divided = false, className, style, children }: SectionCardProps) {
  const bodyClass = [
    flush ? '' : 'p-3',
    divided ? 'divide-y divide-gray-700/40' : '',
  ].filter(Boolean).join(' ')

  return (
    <div
      className={className}
      style={{
        background: 'var(--clr-bg-surface)',
        border: '1px solid var(--clr-border)',
        borderRadius: 'var(--card-radius)',
        overflow: 'hidden',
        ...style,
      }}
    >
      {header != null && (
        <div className="flex items-center gap-1.5 px-3 py-2" style={{ borderBottom: '1px solid var(--clr-border)' }}>
          {header}
        </div>
      )}
      <div className={bodyClass || undefined}>{children}</div>
    </div>
  )
}
