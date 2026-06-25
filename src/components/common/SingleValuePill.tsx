import React, { useEffect, useRef, useState } from 'react'

interface Props {
  value: string
  onClear: () => void
  onContextMenu?: (e: React.MouseEvent) => void
}

export function SingleValuePill({ value, onClear, onContextMenu }: Props) {
  const [selected, setSelected] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const lastClickTimeRef = useRef(0)

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) {
        setSelected(false)
        setExpanded(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [])

  useEffect(() => {
    if (!expanded) return
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setExpanded(false)
    }
    document.addEventListener('keydown', handleEsc)
    return () => document.removeEventListener('keydown', handleEsc)
  }, [expanded])

  function handleClick() {
    const now = Date.now()
    const elapsed = now - lastClickTimeRef.current
    lastClickTimeRef.current = now
    if (selected && elapsed >= 300 && elapsed < 800) {
      setExpanded(true)
    } else {
      setSelected((s) => !s)
      setExpanded(false)
    }
  }

  if (expanded) {
    return (
      <div ref={containerRef}>
        <input
          autoFocus
          readOnly
          value={value}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); setExpanded(false) }
          }}
          onBlur={() => setExpanded(false)}
          className="w-full px-2 py-0.5 text-xs font-mono bg-gray-800 border border-gray-600 text-gray-200"
          style={{ userSelect: 'text', borderRadius: 'var(--border-radius-md)' }}
        />
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className="flex items-center gap-1 px-2 py-0.5 border overflow-hidden max-w-full"
      style={{
        borderRadius: 'var(--border-radius-sm)',
        borderColor: selected ? 'color-mix(in srgb, var(--clr-accent-info) 50%, transparent)' : 'var(--clr-border)',
        backgroundColor: selected ? 'color-mix(in srgb, var(--clr-accent-info) 13%, transparent)' : 'transparent',
        cursor: 'default',
        userSelect: 'none',
      }}
      onClick={handleClick}
      onContextMenu={onContextMenu}
    >
      <span className="flex-1 min-w-0 text-xs font-mono text-gray-200 truncate">{value}</span>
      <button
        type="button"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onClear() }}
        className="flex-shrink-0 text-gray-500 hover:text-gray-300 leading-none ml-1"
        style={{ fontSize: 14 }}
      >
        ×
      </button>
    </div>
  )
}
