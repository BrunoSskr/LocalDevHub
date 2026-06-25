import React from 'react'

export type CountBadgeVariant = 'default' | 'attention' | 'muted'

interface CountBadgeProps {
  count: number
  variant?: CountBadgeVariant
  /** 'sm' shrinks the circle to 15px so it stays under the 16px line-height of
   *  text-xs labels, preventing layout shift when the badge swaps for text */
  size?: 'md' | 'sm'
  /** Color overrides merged over the variant style (e.g. accent-tinted
   *  selected badges) — geometry stays owned by this component */
  style?: React.CSSProperties
}

const variantStyle: Record<CountBadgeVariant, React.CSSProperties> = {
  default: {
    color: 'var(--clr-text-primary)',
    backgroundColor: 'color-mix(in srgb, var(--clr-accent-info) 15%, transparent)',
    border: '0.5px solid color-mix(in srgb, var(--clr-accent-info) 40%, transparent)',
  },
  attention: {
    // warn hue mixed into primary text keeps ≥7:1 on the tint in every skin
    color: 'color-mix(in srgb, var(--clr-accent-warn) 35%, var(--clr-text-primary))',
    backgroundColor: 'color-mix(in srgb, var(--clr-accent-warn) 16%, transparent)',
    border: '0.5px solid color-mix(in srgb, var(--clr-accent-warn) 50%, transparent)',
  },
  muted: {
    color: 'var(--clr-text-micro)',
    backgroundColor: 'color-mix(in srgb, var(--clr-bg-elevated) 25%, transparent)',
    border: '0.5px solid color-mix(in srgb, var(--clr-border-faint) 30%, transparent)',
  },
}

export function CountBadge({ count, variant = 'default', size = 'md', style }: CountBadgeProps) {
  const label = count > 99 ? '99+' : String(count)
  const isPill = count > 99

  const sizeClass = size === 'sm'
    ? `text-[10px] inline-flex items-center justify-center flex-shrink-0 leading-none rounded-full${isPill ? ' px-1 min-w-[20px] h-[15px]' : ' min-w-[15px] h-[15px]'}`
    : `text-micro inline-flex items-center justify-center flex-shrink-0 leading-none rounded-full${isPill ? ' px-1.5 min-w-5 h-5' : ' min-w-5 h-5'}`

  return (
    <span
      className={sizeClass}
      style={{
        ...variantStyle[variant],
        // Skins whose body font has old-style figures (Georgia) override
        // --badge-font-family with a lining-figure stack in skins.css
        fontFamily: 'var(--badge-font-family, inherit)',
        fontVariantNumeric: 'tabular-nums',
        ...style,
      }}
    >
      {/* inner span is a flex item (blockified), so the per-skin optical
          nudge transform applies without moving the circle itself; sm has
          its own token because the 15px circle rounds differently */}
      <span
        style={{
          transform: size === 'sm'
            ? 'translateY(var(--badge-digit-nudge-sm, var(--badge-digit-nudge, 0px)))'
            : 'translateY(var(--badge-digit-nudge, 0px))',
        }}
      >{label}</span>
    </span>
  )
}
