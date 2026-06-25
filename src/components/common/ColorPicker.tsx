import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { HexColorPicker } from 'react-colorful'
import { CURATED_PALETTE, pickContrastingText } from '../../utils/colors'

/**
 * Legacy alias — the curated palette is now defined in `utils/colors.ts`.
 * Kept as a named export so existing imports continue to work.
 */
export const PROJECT_COLORS = CURATED_PALETTE

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return { r: 0, g: 0, b: 0 }
  return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) }
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`
}

interface Props {
  value: string
  onChange: (color: string) => void
  /** Optional palette override. Defaults to CURATED_PALETTE. */
  palette?: readonly string[]
}

export function ColorPicker({ value, onChange, palette = CURATED_PALETTE }: Props) {
  const [showCustom, setShowCustom] = useState(false)
  const trapRef = useFocusTrap<HTMLDivElement>(showCustom)
  const [pickedHex, setPickedHex] = useState(value)
  const [hexInput, setHexInput] = useState(value)
  const [rgb, setRgb] = useState(() => hexToRgb(value))
  const isPreset = palette.includes(value as (typeof palette)[number])

  function openCustom() {
    setPickedHex(value)
    setHexInput(value)
    setRgb(hexToRgb(value))
    setShowCustom(true)
  }

  function applyHex(hex: string) {
    setPickedHex(hex)
    setHexInput(hex)
    setRgb(hexToRgb(hex))
  }

  function handleHexInput(val: string) {
    setHexInput(val)
    if (/^#[0-9a-f]{6}$/i.test(val)) applyHex(val)
  }

  function handleRgbChange(channel: 'r' | 'g' | 'b', raw: string) {
    const parsed = parseInt(raw, 10)
    const v = isNaN(parsed) ? 0 : Math.max(0, Math.min(255, parsed))
    const next = { ...rgb, [channel]: v }
    setRgb(next)
    applyHex(rgbToHex(next.r, next.g, next.b))
  }

  const customPanel = showCustom ? createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/60 z-[var(--z-modal-nested)]"
      onClick={() => setShowCustom(false)}
    >
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        className="bg-gray-800 border border-gray-600 p-4 flex flex-col gap-3"
        style={{ width: 268, borderRadius: 'var(--card-radius)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <HexColorPicker color={pickedHex} onChange={applyHex} style={{ width: '100%', height: 190 }} />

        <div className="w-full border border-gray-600 flex-shrink-0" style={{ height: 26, backgroundColor: pickedHex }} />

        <div className="flex flex-col gap-1">
          <span className="text-micro text-gray-500 uppercase tracking-wider">HEX</span>
          <input
            value={hexInput}
            onChange={(e) => handleHexInput(e.target.value)}
            spellCheck={false}
            className="w-full bg-gray-900 border border-gray-600 px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 font-mono"
          />
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-micro text-gray-500 uppercase tracking-wider">RGB</span>
          <div className="flex gap-2">
            {(['r', 'g', 'b'] as const).map((ch) => (
              <div key={ch} className="flex-1 flex flex-col gap-0.5">
                <span className="text-micro text-gray-400 uppercase">{ch}</span>
                <input
                  type="number"
                  min={0}
                  max={255}
                  value={rgb[ch]}
                  onChange={(e) => handleRgbChange(ch, e.target.value)}
                  className="w-full bg-gray-900 border border-gray-600 px-1.5 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 font-mono"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowCustom(false)}
            className="flex-1 py-1.5 text-xs btn-ghost transition-none"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => { onChange(pickedHex); setShowCustom(false) }}
            className="flex-1 py-1.5 text-xs btn-primary transition-none"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            Apply
          </button>
        </div>
      </div>
    </div>,
    document.body,
  ) : null

  return (
    <>
      <div className="flex flex-wrap gap-2 items-center">
        {palette.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            title={c}
            className="w-7 h-7 border-2 transition-none flex-shrink-0 relative"
            style={{ backgroundColor: c, borderColor: value === c ? pickContrastingText(c) : 'transparent' }}
          >
            {value === c && (
              <span
                className="absolute inset-0 flex items-center justify-center text-micro font-bold pointer-events-none"
                style={{ color: pickContrastingText(c) }}
              >
                ✓
              </span>
            )}
          </button>
        ))}
        {!isPreset && (
          <button
            type="button"
            onClick={openCustom}
            title={value}
            className="w-7 h-7 border-2 transition-none flex-shrink-0 relative"
            style={{ backgroundColor: value, borderColor: pickContrastingText(value) }}
          >
            <span
              className="absolute inset-0 flex items-center justify-center text-micro font-bold pointer-events-none"
              style={{ color: pickContrastingText(value) }}
            >
              ✓
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={openCustom}
          className={`text-xs px-2 py-0.5 border transition-none ${
            showCustom || !isPreset
              ? 'border-blue-400 text-blue-300'
              : 'border-gray-600 text-gray-400 hover:border-gray-400 hover:text-gray-300'
          }`}
          style={{ borderRadius: 'var(--border-radius-md)' }}
        >
          Custom
        </button>
      </div>
      {customPanel}
    </>
  )
}
