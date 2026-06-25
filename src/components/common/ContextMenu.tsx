import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronIcon } from './Icon'

// ── Public types ──────────────────────────────────────────────────────────────

export type MenuItemDef =
  | { kind: 'action'; label: string; icon?: React.ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }
  | { kind: 'separator' }
  | { kind: 'submenu'; label: string; icon?: React.ReactNode; items: MenuItemDef[] }

// ── Internal ──────────────────────────────────────────────────────────────────

type SubmenuState = { items: MenuItemDef[]; x: number; y: number } | null

interface MenuPanelProps {
  items: MenuItemDef[]
  x: number
  y: number
  onClose: () => void
  onSubmenu: ((state: SubmenuState) => void) | null
  isSubmenu?: boolean
  autoFocus?: boolean
}

function MenuPanel({ items, x, y, onClose, onSubmenu, isSubmenu = false, autoFocus = true }: MenuPanelProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const [focusedIdx, setFocusedIdx] = useState(-1)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const navIndices = items.reduce<number[]>((acc, item, i) => {
    if (item.kind !== 'separator') acc.push(i)
    return acc
  }, [])

  // Viewport-aware positioning — runs before paint so there's no flash
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let nx = x
    let ny = y
    // Submenu: x is the parent item's right edge; flip left if needed
    if (isSubmenu && nx + width > vw - 4) {
      nx = Math.max(4, nx - width - 4)
    } else if (!isSubmenu && nx + width > vw - 4) {
      nx = Math.max(4, vw - width - 4)
    }
    if (ny + height > vh - 4) ny = Math.max(4, vh - height - 4)
    if (nx !== x || ny !== y) setPos({ x: nx, y: ny })
  }, [x, y, isSubmenu])

  // Focus first item on mount
  useEffect(() => {
    if (!autoFocus) return
    const first = navIndices[0]
    if (first != null) {
      itemRefs.current[first]?.focus()
      setFocusedIdx(first)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function moveFocus(direction: 1 | -1) {
    const cur = navIndices.indexOf(focusedIdx)
    const next = navIndices[(cur + direction + navIndices.length) % navIndices.length]
    if (next == null) return
    setFocusedIdx(next)
    itemRefs.current[next]?.focus()
  }

  function openSubmenuForItem(i: number) {
    const item = items[i]
    if (item?.kind !== 'submenu' || !onSubmenu) return
    const rect = itemRefs.current[i]?.getBoundingClientRect()
    if (rect) onSubmenu({ items: item.items, x: rect.right, y: rect.top })
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        moveFocus(1)
        break
      case 'ArrowUp':
        e.preventDefault()
        moveFocus(-1)
        break
      case 'ArrowRight': {
        if (items[focusedIdx]?.kind === 'submenu') {
          e.preventDefault()
          openSubmenuForItem(focusedIdx)
        }
        break
      }
      case 'ArrowLeft':
        e.preventDefault()
        // In a submenu: ArrowLeft closes this submenu (returns to parent)
        // In root menu: ArrowLeft closes any open submenu (handled by parent ContextMenu)
        if (isSubmenu) onClose()
        else if (onSubmenu) onSubmenu(null)
        break
      case 'Enter': {
        e.preventDefault()
        const item = items[focusedIdx]
        if (!item) break
        if (item.kind === 'action' && !item.disabled) {
          item.onClick()
          onClose()
        } else if (item.kind === 'submenu') {
          openSubmenuForItem(focusedIdx)
        }
        break
      }
      case 'Tab':
        // Tab closes menu rather than navigating out
        e.preventDefault()
        onClose()
        break
    }
  }

  const baseItem =
    'w-full flex items-center gap-2 px-3 py-[5px] text-sm text-left transition-none outline-none focus:outline-none'

  return (
    <div
      ref={ref}
      role="menu"
      aria-orientation="vertical"
      data-menu-panel="true"
      style={{ position: 'fixed', left: pos.x, top: pos.y, minWidth: 168, maxWidth: 256 }}
      className="devhub-context-menu z-[var(--z-overlay)] bg-[var(--clr-bg-surface)] border border-[var(--clr-border)] rounded-[var(--border-radius-lg)] shadow-lg py-1 select-none"
      onKeyDown={handleKeyDown}
    >
      {items.map((item, i) => {
        if (item.kind === 'separator') {
          return <div key={i} role="separator" className="my-1 border-t border-[var(--clr-border)]" />
        }

        const focused = focusedIdx === i

        if (item.kind === 'submenu') {
          return (
            <button
              key={i}
              ref={(el) => { itemRefs.current[i] = el }}
              role="menuitem"
              aria-haspopup="menu"
              tabIndex={-1}
              className={`${baseItem} ${
                focused
                  ? 'bg-[var(--clr-hover-bg)] text-[var(--clr-text-primary)]'
                  : 'text-[var(--clr-text-secondary)] hover:bg-[var(--clr-hover-bg)] hover:text-[var(--clr-text-primary)]'
              }`}
              onMouseEnter={() => {
                setFocusedIdx(i)
                if (hoverTimer.current) clearTimeout(hoverTimer.current)
                hoverTimer.current = setTimeout(() => openSubmenuForItem(i), 80)
              }}
              onMouseLeave={() => {
                if (hoverTimer.current) clearTimeout(hoverTimer.current)
              }}
              onFocus={() => setFocusedIdx(i)}
            >
              {item.icon && <span className="flex-shrink-0 flex items-center">{item.icon}</span>}
              <span className="flex-1 truncate">{item.label}</span>
              <ChevronIcon size={9} direction="right" color="var(--clr-text-dim)" transition={false} />
            </button>
          )
        }

        // kind === 'action'
        const textCls = item.danger
          ? `text-[var(--clr-accent-danger)]`
          : focused
            ? 'text-[var(--clr-text-primary)]'
            : 'text-[var(--clr-text-secondary)] hover:text-[var(--clr-text-primary)]'

        return (
          <button
            key={i}
            ref={(el) => { itemRefs.current[i] = el }}
            role="menuitem"
            disabled={item.disabled}
            tabIndex={-1}
            className={`${baseItem} ${focused ? 'bg-[var(--clr-hover-bg)]' : 'hover:bg-[var(--clr-hover-bg)]'} ${textCls} ${item.disabled ? 'opacity-40 cursor-default pointer-events-none' : ''}`}
            onMouseEnter={() => {
              setFocusedIdx(i)
              if (hoverTimer.current) clearTimeout(hoverTimer.current)
              if (onSubmenu) onSubmenu(null)
            }}
            onFocus={() => setFocusedIdx(i)}
            onClick={() => {
              if (!item.disabled) {
                item.onClick()
                onClose()
              }
            }}
          >
            {item.icon && <span className="flex-shrink-0 flex items-center">{item.icon}</span>}
            <span className="flex-1 truncate">{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}

// ── ContextMenu ───────────────────────────────────────────────────────────────

interface ContextMenuProps {
  items: MenuItemDef[]
  x: number
  y: number
  onClose: () => void
}

export function ContextMenu({ items, x, y, onClose }: ContextMenuProps) {
  const [submenu, setSubmenu] = useState<SubmenuState>(null)
  const prevFocus = useRef<HTMLElement | null>(null)

  // Save trigger focus; restore when menu unmounts
  useEffect(() => {
    prevFocus.current = document.activeElement as HTMLElement
    return () => { prevFocus.current?.focus() }
  }, [])

  // Escape: close submenu first, then menu
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (submenu) setSubmenu(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, submenu])

  // Window blur closes menu
  useEffect(() => {
    const fn = () => onClose()
    window.addEventListener('blur', fn)
    return () => window.removeEventListener('blur', fn)
  }, [onClose])

  // Scroll closes menu
  useEffect(() => {
    const fn = () => onClose()
    window.addEventListener('scroll', fn, { capture: true, passive: true })
    return () => window.removeEventListener('scroll', fn, true)
  }, [onClose])

  // Outside click: close if click lands outside all menu panels
  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      const panels = document.querySelectorAll('[data-menu-panel]')
      for (const panel of panels) {
        if (panel.contains(e.target as Node)) return
      }
      onClose()
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [onClose])

  return createPortal(
    <>
      <MenuPanel
        items={items}
        x={x}
        y={y}
        onClose={onClose}
        onSubmenu={setSubmenu}
      />
      {submenu && (
        <MenuPanel
          items={submenu.items}
          x={submenu.x}
          y={submenu.y}
          onClose={onClose}
          onSubmenu={null}
          isSubmenu
        />
      )}
    </>,
    document.body,
  )
}

// ── useContextMenu hook ───────────────────────────────────────────────────────

export function useContextMenu() {
  const [state, setState] = useState<{ items: MenuItemDef[]; x: number; y: number } | null>(null)

  const openMenu = useCallback((e: React.MouseEvent, items: MenuItemDef[]) => {
    e.preventDefault()
    setState({ items, x: e.clientX, y: e.clientY })
  }, [])

  const closeMenu = useCallback(() => setState(null), [])

  const menuNode = state
    ? <ContextMenu items={state.items} x={state.x} y={state.y} onClose={closeMenu} />
    : null

  return { openMenu, menuNode }
}
