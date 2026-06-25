import React, { useEffect, useRef, useState } from 'react'
import { api } from '../../utils/ipc'
import { useUIStore } from '../../store/uiStore'
import { useContextMenu, type MenuItemDef } from './ContextMenu'

export interface LinkedPath {
  path: string
  kind: 'file' | 'folder'
  missing?: boolean
}

interface Props {
  paths: LinkedPath[]
  onChange: (paths: LinkedPath[]) => void
  readOnly?: boolean
  accentColor?: string
}

function truncateLeft(s: string, max = 44): string {
  return s.length > max ? '…' + s.slice(-(max - 1)) : s
}

function openLinkedPath(lp: LinkedPath) {
  if (lp.kind === 'folder') api.showInFolder(lp.path)
  else api.openPath(lp.path)
}

export function LinkedFilesList({ paths, onChange, readOnly = false, accentColor = 'var(--clr-project-default)' }: Props) {
  const { openMenu, menuNode } = useContextMenu()
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set())
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null)
  const prevLengthRef = useRef(paths.length)
  const containerRef = useRef<HTMLDivElement>(null)
  // Tracks the timestamp of the last click per pill index for slow-double-click detection
  const clickTimesRef = useRef<Map<number, number>>(new Map())
  // Set when mousedown originates inside the expanded pill — prevents blur/click from closing it
  const mousedownInPill = useRef(false)

  // Clear selection and expanded state when the path list changes (add/remove)
  useEffect(() => {
    if (paths.length !== prevLengthRef.current) {
      setSelectedIndices(new Set())
      setExpandedIndex(null)
      prevLengthRef.current = paths.length
    }
  }, [paths.length])

  // Click anywhere outside this component → deselect all pills
  useEffect(() => {
    function handleDocClick(e: MouseEvent) {
      if (!containerRef.current) return
      if (containerRef.current.contains(e.target as Node)) return
      if (mousedownInPill.current) return  // drag originated inside pill — not a real outside click
      setSelectedIndices(new Set())
      setExpandedIndex(null)
    }
    document.addEventListener('click', handleDocClick)
    return () => document.removeEventListener('click', handleDocClick)
  }, [])

  // While a pill is expanded: capture-phase mousedown sets the flag when the drag starts inside
  // the pill. Capture fires before focus-change/blur, so the flag is already set when onBlur runs.
  // Mouseup clears it deferred (after click handlers have checked it).
  useEffect(() => {
    if (expandedIndex === null) return
    const onDown = (e: MouseEvent) => {
      const pill = containerRef.current?.querySelector('[data-expanded-pill]')
      if (pill?.contains(e.target as Node)) mousedownInPill.current = true
    }
    const onUp = () => { setTimeout(() => { mousedownInPill.current = false }, 0) }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('mouseup', onUp)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('mouseup', onUp)
      mousedownInPill.current = false
    }
  }, [expandedIndex])

  const selectedIndicesRef = useRef(selectedIndices)
  selectedIndicesRef.current = selectedIndices
  const pathsRef = useRef(paths)
  pathsRef.current = paths
  const expandedIndexRef = useRef(expandedIndex)
  expandedIndexRef.current = expandedIndex

  // Ctrl+C: copy selected paths to clipboard
  // When a pill is expanded, the expanded pill's own onKeyDown takes over — don't interfere.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!e.ctrlKey || e.key !== 'c') return
      if (expandedIndexRef.current !== null) return
      if (selectedIndicesRef.current.size === 0) return
      e.stopPropagation()
      e.preventDefault()
      const selectedPaths = [...selectedIndicesRef.current]
        .sort((a, b) => a - b)
        .map((i) => pathsRef.current[i])
        .filter(Boolean)
        .map((lp) => lp.path)
      const text = selectedPaths.join('\n')
      api.copyToClipboard(text).then(() => {
        const notification =
          selectedPaths.length === 1
            ? `Path copied: ${selectedPaths[0]}`
            : `Copied: ${selectedPaths.length} paths`
        useUIStore.getState().showCopyNotification(notification)
      })
    }
    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [])

  function handlePillClick(e: React.MouseEvent, idx: number) {
    e.stopPropagation()
    const now = Date.now()
    const last = clickTimesRef.current.get(idx) ?? 0
    const delta = now - last
    clickTimesRef.current.set(idx, now)

    if (delta >= 300 && delta <= 800) {
      // Slow double-click → expand to show full read-only path
      setExpandedIndex(idx)
      setSelectedIndices(new Set([idx]))
      return
    }
    if (delta < 300) {
      // Fast double-click — handled by onDoubleClick (open file)
      return
    }

    // Normal single click → select / deselect
    setExpandedIndex(null)
    setSelectedIndices((prev) => {
      const next = new Set(prev)
      if (e.ctrlKey || e.metaKey) {
        if (next.has(idx)) next.delete(idx)
        else next.add(idx)
      } else {
        if (next.size === 1 && next.has(idx)) {
          next.clear()
        } else {
          next.clear()
          next.add(idx)
        }
      }
      return next
    })
  }

  function handlePillDoubleClick(e: React.MouseEvent, lp: LinkedPath) {
    e.stopPropagation()
    openLinkedPath(lp)
  }

  function handlePillContextMenu(e: React.MouseEvent, lp: LinkedPath) {
    e.stopPropagation()
    const ui = useUIStore.getState()
    const items: MenuItemDef[] = []
    if (lp.kind === 'file') {
      items.push({
        kind: 'action',
        label: 'Open file',
        onClick: async () => {
          const result = await api.openPath(lp.path) as { error?: string } | null
          if (result?.error) ui.showCopyNotification(result.error, 'warning')
        },
      })
    }
    items.push({
      kind: 'action',
      label: 'Open location',
      onClick: async () => {
        const result = await api.showInFolder(lp.path) as { error?: string } | null
        if (result?.error) ui.showCopyNotification(result.error, 'warning')
      },
    })
    items.push({ kind: 'separator' })
    items.push({
      kind: 'action',
      label: 'Copy path',
      onClick: async () => {
        await api.copyToClipboard(lp.path)
        ui.showCopyNotification(`Path copied: ${lp.path}`)
      },
    })
    openMenu(e, items)
  }

  async function addFile() {
    const p = await api.selectFile()
    if (p) onChange([...paths, { path: p, kind: 'file' }])
  }

  async function addFolder() {
    const p = await api.selectFolder()
    if (p) onChange([...paths, { path: p, kind: 'folder' }])
  }

  function remove(idx: number) {
    onChange(paths.filter((_, i) => i !== idx))
  }

  async function updateMissingPath(idx: number) {
    const p = await api.selectFile()
    if (!p) return
    onChange(paths.map((lp, i) => (i === idx ? { path: p, kind: lp.kind } : lp)))
  }

  return (
    <div
      ref={containerRef}
      className="flex flex-col gap-1.5"
      onClick={() => { if (mousedownInPill.current) return; setSelectedIndices(new Set()); setExpandedIndex(null) }}
    >
      {menuNode}
      {!readOnly && (
        <label className="block text-xs text-gray-400">
          Linked files / folders <span className="text-gray-400">(optional)</span>
        </label>
      )}

      {paths.length > 0 && (
        <div className="flex flex-col gap-1">
          {paths.map((lp, i) => {
            const isSelected = selectedIndices.has(i)
            const isExpanded = expandedIndex === i

            if (lp.missing) {
              return (
                <div
                  key={i}
                  className="linked-path-pill flex flex-col gap-1.5 bg-red-950/30 border border-red-800 px-2 py-1.5 cursor-pointer"
                  style={{
                    userSelect: 'none',
                    ...(isSelected ? {
                      outline: `2px solid ${accentColor}`,
                      backgroundColor: `${accentColor}33`,
                    } : undefined),
                  }}
                  onClick={(e) => handlePillClick(e, i)}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onContextMenu={(e) => handlePillContextMenu(e, lp)}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-red-400 text-xs leading-none">⚠</span>
                    <span className="text-xs text-red-300 font-medium">File not found</span>
                  </div>
                  <span className="text-micro font-mono text-gray-500 break-all leading-relaxed">
                    {lp.path}
                  </span>
                  {!readOnly && (
                    <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); updateMissingPath(i) }}
                        className="text-xs text-gray-300 hover:text-blue-400 px-2 py-0.5 border border-gray-600 hover:border-blue-600"
                      >
                        Update path
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); remove(i) }}
                        className="text-xs text-gray-400 hover:text-red-400 px-2 py-0.5 border border-gray-700 hover:border-red-600"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              )
            }

            // Expanded state — shows full path as selectable read-only text
            if (isExpanded) {
              return (
                <div
                  key={i}
                  data-expanded-pill
                  className="linked-path-pill flex items-center gap-1.5 bg-gray-900 border px-2 py-1"
                  style={{
                    userSelect: 'none',
                    outline: `2px solid ${accentColor}`,
                    backgroundColor: `${accentColor}22`,
                    borderColor: accentColor,
                  }}
                  onContextMenu={(e) => handlePillContextMenu(e, lp)}
                  onKeyDown={(e) => {
                    if (e.key === 'c' && (e.ctrlKey || e.metaKey)) {
                      const active = document.activeElement as HTMLInputElement | null
                      const hasSelection = active
                        && active.selectionStart !== null
                        && active.selectionStart !== active.selectionEnd
                      e.stopPropagation()
                      if (!hasSelection) e.preventDefault()
                      // with selection: browser copies natively, no notification
                      // without selection: do nothing
                    }
                  }}
                >
                  <span className="text-gray-500 text-xs flex-shrink-0">
                    {lp.kind === 'folder' ? '📁' : '📄'}
                  </span>
                  <input
                    type="text"
                    readOnly
                    autoFocus
                    value={lp.path}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        setExpandedIndex(null)
                      }
                    }}
                    onBlur={(e) => {
                      if (mousedownInPill.current) {
                        const input = e.target as HTMLInputElement
                        const start = input.selectionStart
                        const end = input.selectionEnd
                        input.focus()
                        if (start !== null && end !== null) input.setSelectionRange(start, end)
                        return
                      }
                      setExpandedIndex(null)
                    }}
                    className="flex-1 min-w-0 bg-transparent focus:outline-none text-xs font-mono text-gray-200"
                    style={{ userSelect: 'text', cursor: 'text' }}
                  />
                </div>
              )
            }

            // Normal (truncated) pill
            return (
              <div
                key={i}
                className="linked-path-pill flex items-center gap-1.5 bg-gray-900 border border-gray-600 px-2 py-1 cursor-pointer group"
                style={{
                  userSelect: 'none',
                  ...(isSelected ? {
                    outline: `2px solid ${accentColor}`,
                    backgroundColor: `${accentColor}33`,
                    borderColor: accentColor,
                  } : undefined),
                }}
                onClick={(e) => handlePillClick(e, i)}
                onDoubleClick={(e) => handlePillDoubleClick(e, lp)}
                onContextMenu={(e) => handlePillContextMenu(e, lp)}
                title="Click to select · Double-click to open · Slow double-click to see full path"
              >
                <span className="text-gray-500 text-xs flex-shrink-0">
                  {lp.kind === 'folder' ? '📁' : '📄'}
                </span>
                <span className="text-xs font-mono text-gray-300 flex-1 min-w-0 truncate">
                  {truncateLeft(lp.path)}
                </span>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openLinkedPath(lp) }}
                  title="Open"
                  className="text-gray-600 hover:text-blue-400 text-xs flex-shrink-0 px-0.5 opacity-0 group-hover:opacity-100 transition-none"
                >
                  ↗
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); remove(i) }}
                    className="text-gray-600 hover:text-red-400 text-xs flex-shrink-0 leading-none px-0.5"
                  >
                    ×
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}

      {!readOnly && (
        <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={addFile}
            className="text-xs text-gray-400 hover:text-blue-400 px-2 py-1 border border-gray-600 hover:border-blue-600"
          >
            + Link file
          </button>
          <button
            type="button"
            onClick={addFolder}
            className="text-xs text-gray-400 hover:text-blue-400 px-2 py-1 border border-gray-600 hover:border-blue-600"
          >
            + Link folder
          </button>
        </div>
      )}
    </div>
  )
}
