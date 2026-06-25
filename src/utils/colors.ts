export const DEFAULT_PROJECT_COLOR = '#7FB2E5'

/** Matches --clr-type-default. Hex needed where value is used in template-literal alpha (e.g. `${color}38`). */
export const DEFAULT_TYPE_COLOR = '#52708a'

/** Neutral gray used as project-color fallback when a project isn't found (template-literal alpha safe). */
export const NEUTRAL_COLOR = '#6b7280'

/**
 * Curated 10-color pastel palette for projects and resource types.
 * Lifted in lightness and pulled in on saturation so colors feel soft and
 * cohesive on the dark theme. Foreground text is chosen by pickContrastingText.
 */
export const CURATED_PALETTE = [
  '#7FB2E5', // pastel blue
  '#7FC9A8', // pastel teal
  '#F0BC85', // pastel orange
  '#ADA6E3', // pastel lavender
  '#E89A7E', // pastel terracotta
  '#EC9999', // pastel red
  '#AECC85', // pastel lime
  '#E5A4BE', // pastel pink
  '#82CFDE', // pastel cyan
  '#B0AEA6', // pastel neutral
] as const

/**
 * Pick a readable foreground (#fff or #111827) for an arbitrary hex background.
 * Uses the W3C relative-luminance formula. Threshold tuned for the pastel palette —
 * most pastels land in the 0.4-0.6 luminance range and read best with dark text.
 */
export function pickContrastingText(bg: string): '#ffffff' | '#111827' {
  const hex = bg.replace('#', '').slice(0, 6)
  if (hex.length !== 6) return '#ffffff'
  const r = parseInt(hex.slice(0, 2), 16) / 255
  const g = parseInt(hex.slice(2, 4), 16) / 255
  const b = parseInt(hex.slice(4, 6), 16) / 255
  // Linearised relative luminance
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  return L > 0.38 ? '#111827' : '#ffffff'
}
