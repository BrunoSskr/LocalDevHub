import React, { CSSProperties } from 'react'

interface BaseIconProps {
  size?: number
  color?: string
  className?: string
  style?: CSSProperties
  title?: string
}

function svgProps(p: BaseIconProps, extra: Partial<React.SVGAttributes<SVGSVGElement>> = {}) {
  const { size = 12, color, className, style, title } = p
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none' as const,
    stroke: color ?? 'currentColor',
    strokeWidth: 2 as const,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    style: { flexShrink: 0, ...style },
    'aria-label': title,
    role: title ? 'img' : undefined,
    ...extra,
  }
}

type ChevronDirection = 'down' | 'up' | 'right' | 'left'

const CHEVRON_ROT: Record<ChevronDirection, number> = {
  down: 0,
  up: 180,
  right: -90,
  left: 90,
}

export function ChevronIcon({
  direction = 'down',
  size = 10,
  color,
  className,
  style,
  transition = true,
}: BaseIconProps & { direction?: ChevronDirection; transition?: boolean }) {
  return (
    <svg
      {...svgProps({ size, color, className, style: {
        ...style,
        transform: `rotate(${CHEVRON_ROT[direction]}deg)`,
        transition: transition ? 'transform 0.15s ease' : undefined,
      } }, { strokeWidth: 3 })}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}

export function GripVerticalIcon(p: BaseIconProps) {
  const { size = 12, color, className, style } = p
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={color ?? 'currentColor'}
      className={className}
      style={{ flexShrink: 0, ...style }}
    >
      <circle cx="9"  cy="6"  r="1.4" />
      <circle cx="15" cy="6"  r="1.4" />
      <circle cx="9"  cy="12" r="1.4" />
      <circle cx="15" cy="12" r="1.4" />
      <circle cx="9"  cy="18" r="1.4" />
      <circle cx="15" cy="18" r="1.4" />
    </svg>
  )
}

export function LockIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  )
}

export function StarIcon({
  filled = false,
  size = 13,
  color,
  className,
  style,
  title,
}: BaseIconProps & { filled?: boolean }) {
  return (
    <svg
      {...svgProps({ size, color, className, style, title }, {
        fill: filled ? (color ?? 'currentColor') : 'none',
      })}
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  )
}

export function SearchIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.35-4.35" />
    </svg>
  )
}

export function HomeIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p, { strokeWidth: 1.75 })}>
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  )
}

export function LayersIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p, { strokeWidth: 1.75 })}>
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  )
}

export function TagIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p, { strokeWidth: 1.75 })}>
      <path d="M20.59 13.41L13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  )
}

export function SettingsIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p, { strokeWidth: 1.75 })}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

export function ClockIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  )
}

export function EyeIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export function EyeOffIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  )
}

export function PlusIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <line x1="12" y1="5"  x2="12" y2="19" />
      <line x1="5"  y1="12" x2="19" y2="12" />
    </svg>
  )
}

export function TrashIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  )
}

export function AlertTriangleIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9"  x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  )
}

export function FilterIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
  )
}

export function XIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <line x1="18" y1="6"  x2="6"  y2="18" />
      <line x1="6"  y1="6"  x2="18" y2="18" />
    </svg>
  )
}

export function CheckIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

export function FolderIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  )
}

export function FileIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  )
}

export function ExternalLinkIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  )
}

export function ListIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <line x1="8"  y1="6"  x2="21" y2="6" />
      <line x1="8"  y1="12" x2="21" y2="12" />
      <line x1="8"  y1="18" x2="21" y2="18" />
      <line x1="3"  y1="6"  x2="3.01" y2="6" />
      <line x1="3"  y1="12" x2="3.01" y2="12" />
      <line x1="3"  y1="18" x2="3.01" y2="18" />
    </svg>
  )
}

export function ListOrderedIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <line x1="10" y1="6"  x2="21" y2="6" />
      <line x1="10" y1="12" x2="21" y2="12" />
      <line x1="10" y1="18" x2="21" y2="18" />
      <path d="M4 6h1v4" />
      <path d="M4 10h2" />
      <path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
    </svg>
  )
}

export function CodeIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </svg>
  )
}

export function KeyboardIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <rect x="2" y="6" width="20" height="13" rx="2" ry="2" />
      <line x1="7"  y1="11" x2="7.01"  y2="11" />
      <line x1="11" y1="11" x2="11.01" y2="11" />
      <line x1="15" y1="11" x2="15.01" y2="11" />
      <line x1="19" y1="11" x2="19.01" y2="11" />
      <line x1="7"  y1="15" x2="17" y2="15" />
    </svg>
  )
}

export function ArrowRightIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  )
}

/** Custom / drag order — clean 2×2 dot grip */
export function SortCustomIcon(p: BaseIconProps) {
  const { size = 12, color, className, style } = p
  return (
    <svg
      width={size} height={size} viewBox="0 0 10 10"
      fill={color ?? 'currentColor'}
      className={className} style={{ flexShrink: 0, ...style }}
    >
      <circle cx="2.5" cy="2.5" r="1.5"/>
      <circle cx="7.5" cy="2.5" r="1.5"/>
      <circle cx="2.5" cy="7.5" r="1.5"/>
      <circle cx="7.5" cy="7.5" r="1.5"/>
    </svg>
  )
}

/** Sort alphabetically — "A" wedge + downward arrow */
export function SortAlphaIcon(p: BaseIconProps) {
  const { size = 12, color, className, style } = p
  return (
    <svg
      width={size} height={size} viewBox="0 0 16 14"
      fill="none" stroke={color ?? 'currentColor'} strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round"
      className={className} style={{ flexShrink: 0, ...style }}
    >
      {/* A */}
      <path d="M2 10 L5 3 L8 10" />
      <line x1="3.3" y1="7.5" x2="6.7" y2="7.5" />
      {/* ↓ arrow */}
      <line x1="12" y1="2" x2="12" y2="12" />
      <polyline points="10,10 12,12 14,10" />
    </svg>
  )
}

/** Sort by count — descending bar chart */
export function SortBarIcon(p: BaseIconProps) {
  const { size = 12, color, className, style } = p
  return (
    <svg
      width={size} height={size} viewBox="0 0 12 10"
      fill={color ?? 'currentColor'}
      className={className} style={{ flexShrink: 0, ...style }}
    >
      <rect x="0"   y="0" width="3" height="10" rx="0.5"/>
      <rect x="4.5" y="3" width="3" height="7"  rx="0.5"/>
      <rect x="9"   y="6" width="3" height="4"  rx="0.5"/>
    </svg>
  )
}

export function ActivityIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p, { strokeWidth: 1.75 })}>
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  )
}

export function InfoIcon(p: BaseIconProps) {
  return (
    <svg {...svgProps(p)}>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  )
}
