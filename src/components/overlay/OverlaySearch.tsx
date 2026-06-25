import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Highlight } from '../common/Highlight'
import { TypeBadge } from '../common/TypeBadge'
import {
  buildSearchResults,
  buildAllResourceResults,
  extractContentUrl,
} from '../../utils/buildSearchResults'
import type { SearchResult, SearchResultResource, SearchData } from '../../utils/buildSearchResults'
import type { OverlayNavTarget } from '../../types/electron'
import { RESOURCE_TYPE_COLORS } from '../../utils/resourceTypeColors'
import { DEFAULT_TYPE_COLOR } from '../../utils/colors'
import { useSettingsStore } from '../../store/settingsStore'
import { useInvalidation } from '../../utils/dataEvents'

// ── Token model ───────────────────────────────────────────────────────────────

type TokenKind = 'text' | 'tag' | 'project' | 'group'

interface Token {
  kind: TokenKind
  value: string
}

// ! = group (Shift+1), " = project (Shift+2), # = tag (Shift+3)
const SYMBOL_TO_KIND: Record<string, Exclude<TokenKind, 'text'>> = {
  '!': 'group',
  '"': 'project',
  '#': 'tag',
}

const TOKEN_COLOR: Record<TokenKind, string> = {
  text: 'var(--clr-border)',
  group: 'var(--c-group)',
  project: 'var(--clr-project-default)',
  tag: 'var(--c-tag)',
}

const TOKEN_LABEL: Record<Exclude<TokenKind, 'text'>, string> = {
  group: 'group',
  project: 'project',
  tag: 'tag',
}

const CHIP_PLACEHOLDER: Record<TokenKind, string> = {
  text: '',
  group: 'group name…',
  project: 'project name…',
  tag: 'tag name…',
}

// Max tag chips on an unselected result row; the selected (or hovered —
// hover selects) row reveals all of its tags.
const RESULT_TAG_LIMIT = 2

// ── Committed token chip ──────────────────────────────────────────────────────

function TokenChip({ token, onRemove }: { token: Token; onRemove: () => void }) {
  const color = TOKEN_COLOR[token.kind]
  return (
    <span
      className="flex items-center flex-shrink-0"
      style={{
        padding: '1px 5px 1px 7px',
        backgroundColor: token.kind !== 'text' ? `color-mix(in srgb, ${color} 8%, transparent)` : 'var(--clr-bg-elevated)',
        color: token.kind !== 'text' ? `color-mix(in srgb, ${color} var(--chip-text-mix, 30%), var(--clr-text-primary))` : 'var(--clr-text-secondary)',
        border: `1px solid ${token.kind !== 'text' ? `color-mix(in srgb, ${color} 25%, transparent)` : 'var(--clr-border)'}`,
        borderLeft: `2px solid ${color}`,
        borderRadius: 'var(--border-radius-sm)',
        fontSize: 11,
        lineHeight: '18px',
        whiteSpace: 'nowrap',
        gap: 3,
      }}
    >
      {token.kind === 'tag' ? `#${token.value}` : token.value}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onRemove}
        style={{
          lineHeight: 1,
          padding: '0 0 0 2px',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: 'inherit',
          opacity: 0.5,
          fontSize: 14,
        }}
      >
        ×
      </button>
    </span>
  )
}

// ── Kind chip (in result rows) ─────────────────────────────────────────────────

function KindChip({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="text-micro font-mono font-medium px-1 py-0.5 flex-shrink-0 uppercase"
      style={{
        backgroundColor: `color-mix(in srgb, ${color} 9%, transparent)`,
        color: `color-mix(in srgb, ${color} var(--chip-text-mix, 30%), var(--clr-text-primary))`,
        border: `1px solid color-mix(in srgb, ${color} 25%, transparent)`,
        borderRadius: 'var(--border-radius-sm)',
        fontSize: 10,
        lineHeight: '14px',
        letterSpacing: '0.04em',
      }}
    >
      {label}
    </span>
  )
}

// ── Result row ────────────────────────────────────────────────────────────────

interface RowProps {
  result: SearchResult
  terms: string[]
  // terms plus lowercased #-token filter values — tag chips must surface a
  // match caused by a tag token, not just by free text
  tagTerms: string[]
  selected: boolean
  onClick: () => void
  rowRef?: React.Ref<HTMLDivElement>
}

function ResultRowImpl({ result, terms, tagTerms, selected, onClick, rowRef }: RowProps) {
  const bg = selected ? 'var(--clr-bg-elevated)' : 'transparent'

  if (result.kind === 'resource') {
    return (
      <div
        ref={rowRef}
        onClick={onClick}
        className="flex items-start gap-2 px-3 py-2 cursor-pointer"
        style={{ backgroundColor: bg, borderLeft: `3px solid ${selected ? result.typeColor : 'transparent'}` }}
      >
        <div className="mt-0.5 flex-shrink-0">
          <TypeBadge abbreviation={result.typeAbbreviation} color={result.typeColor} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm text-gray-100 truncate">
            <Highlight text={result.name} terms={terms} />
          </div>
          {(result.groupName || result.projectName) && (
            <div className="flex items-center gap-1 mt-0.5">
              {result.groupName && (
                <>
                  <span className="text-xs text-gray-400 truncate max-w-[120px]">{result.groupName}</span>
                  <span className="text-xs text-gray-500">›</span>
                </>
              )}
              {result.projectName && (
                <span className="text-xs font-medium truncate max-w-[150px]" style={{ color: `color-mix(in srgb, ${result.projectColor} var(--chip-text-mix, 30%), var(--clr-text-primary))` }}>
                  {result.projectName}
                </span>
              )}
            </div>
          )}
          {result.matchedField && (
            <div className="text-xs text-gray-500 truncate mt-0.5">
              matched in <span className="text-gray-400">{result.matchedField.fieldName}</span>
              {result.matchedField.excerpt ? `: ${result.matchedField.excerpt}` : ''}
            </div>
          )}
        </div>
        {result.tags.length > 0 && (() => {
          const isMatch = (t: string) => tagTerms.some((q) => t.toLowerCase().includes(q))
          // Matched tags first so the reason a row is in the results is never
          // hidden by truncation; original order within each partition
          const ordered = tagTerms.length > 0
            ? [...result.tags.filter(isMatch), ...result.tags.filter((t) => !isMatch(t))]
            : result.tags
          const visible = selected ? ordered : ordered.slice(0, RESULT_TAG_LIMIT)
          const hiddenCount = ordered.length - visible.length
          const chipStyle: React.CSSProperties = {
            color: `color-mix(in srgb, ${result.typeColor} var(--chip-text-mix, 30%), var(--clr-text-primary))`,
            border: `1px solid ${result.typeColor}35`,
            backgroundColor: `${result.typeColor}10`,
            borderRadius: 'var(--border-radius-sm)',
            fontSize: 10,
          }
          return (
            <div
              className={`flex gap-1 flex-shrink-0 mt-0.5 ${selected ? 'flex-wrap justify-end' : ''}`}
              style={selected ? { maxWidth: '50%' } : undefined}
            >
              {visible.map((t, i) => (
                <span
                  key={t}
                  className="text-micro px-1 py-px"
                  style={{
                    ...chipStyle,
                    // Chips past the compact limit only exist while selected:
                    // fade them in — opacity only, never animate height
                    ...(selected && i >= RESULT_TAG_LIMIT
                      ? { animation: 'overlay-tag-fade 120ms ease-out' }
                      : {}),
                  }}
                >
                  #<Highlight text={t} terms={tagTerms} />
                </span>
              ))}
              {hiddenCount > 0 && (
                <span className="text-micro px-1 py-px" style={chipStyle}>
                  +{hiddenCount}
                </span>
              )}
            </div>
          )
        })()}
      </div>
    )
  }

  if (result.kind === 'project') {
    return (
      <div
        ref={rowRef}
        onClick={onClick}
        className="flex items-center gap-2 px-3 py-2 cursor-pointer"
        style={{ backgroundColor: bg, borderLeft: `3px solid ${selected ? result.color : 'transparent'}` }}
      >
        <KindChip label="PRJ" color={result.color} />
        <div className="flex-1 min-w-0 text-sm text-gray-100 truncate">
          <Highlight text={result.name} terms={terms} />
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {result.groupName && (
            <span className="text-xs text-gray-500 truncate max-w-[120px]">{result.groupName}</span>
          )}
          {result.projectTags.length > 0 && (
            <span className="text-xs text-gray-600">
              · {result.projectTags.length} tag{result.projectTags.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      </div>
    )
  }

  if (result.kind === 'group') {
    return (
      <div
        ref={rowRef}
        onClick={onClick}
        className="flex items-center gap-2 px-3 py-2 cursor-pointer"
        style={{ backgroundColor: bg, borderLeft: `3px solid ${selected ? 'var(--c-group)' : 'transparent'}` }}
      >
        <KindChip label="GRP" color="var(--c-group)" />
        <div className="flex-1 min-w-0 text-sm text-gray-100 truncate">
          <Highlight text={result.name} terms={terms} />
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {result.tags.length > 0 && (
            <span className="text-xs text-gray-500">{result.tags.slice(0, RESULT_TAG_LIMIT).join(', ')}</span>
          )}
          <span className="text-xs text-gray-600">{result.projectCount} proj</span>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={rowRef}
      onClick={onClick}
      className="flex items-center gap-2 px-3 py-2 cursor-pointer"
      style={{ backgroundColor: bg, borderLeft: `3px solid ${selected ? 'var(--c-tag)' : 'transparent'}` }}
    >
      <KindChip label="#" color="var(--c-tag)" />
      <div className="flex-1 min-w-0 text-sm text-gray-100 truncate">
        <Highlight text={result.name} terms={terms} />
      </div>
      <span className="text-xs text-gray-500 flex-shrink-0">tag category</span>
    </div>
  )
}

// Arrow-key navigation re-renders only the two rows whose `selected` flipped.
// onClick/rowRef are deliberately excluded from the comparison: they are
// recreated every render but only capture the row's result and index, which are
// stable whenever the compared props are.
const ResultRow = React.memo(
  ResultRowImpl,
  (prev, next) =>
    prev.result === next.result &&
    prev.terms === next.terms &&
    prev.tagTerms === next.tagTerms &&
    prev.selected === next.selected,
)

// ── Main component ─────────────────────────────────────────────────────────────

export function OverlaySearch() {
  const [tokens, setTokens] = useState<Token[]>([])
  // activeKind is the current input mode; activeValue is what's typed (no prefix symbol)
  const [activeKind, setActiveKind] = useState<TokenKind>('text')
  const [activeValue, setActiveValue] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [data, setData] = useState<SearchData | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map())
  // Refs so the global capture-phase keydown handler can read current state without stale closure
  const overlayResultLimit = useSettingsStore((s) => s.settings.overlayResultLimit)
  const overlayEnterAction = useSettingsStore((s) => s.settings.overlayEnterAction)

  const activeValueRef = useRef(activeValue)
  activeValueRef.current = activeValue
  const activeKindRef = useRef(activeKind)
  activeKindRef.current = activeKind
  const tokensRef = useRef(tokens)
  tokensRef.current = tokens
  const listRef = useRef<HTMLDivElement>(null)

  // ── Pointer/keyboard arbitration ───────────────────────────────────────────
  // Hover selects the row under the cursor, but a keyboard-driven scroll slides
  // rows under a *stationary* pointer — which must NOT hijack the selection.
  // Selection is therefore driven only by mousemove with changed client
  // coordinates: a scroll emits a mousemove with the SAME coordinates (the
  // pointer didn't physically move), so comparing coordinates filters it out.
  const lastPointerRef = useRef({ x: -1, y: -1 })
  // Set when a selection change came from hover, so the scroll-into-view effect
  // can skip — the hovered row is already under the cursor; don't yank the list.
  const selectionFromHoverRef = useRef(false)

  // ── Data fetching ──────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    const [projects, groups, tagCategories, types] = await Promise.all([
      window.electronAPI.getProjects(),
      window.electronAPI.getGroups(),
      window.electronAPI.getAllTagCategories(),
      window.electronAPI.getResourceTypes(),
    ])
    const resourceArrays = await Promise.all(
      projects.map((p) => window.electronAPI.getResourcesByProject(p.id)),
    )
    setData({ groups, projects, resources: resourceArrays.flat(), tagCategories, types })
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  // Live updates: any data mutation in either window (or the watcher) lands
  // here as a coalesced batch — refetch the search corpus so the next
  // keystroke reflects it. Replaces the old refetch-on-window-focus.
  useInvalidation(
    ['resource', 'tag', 'tagCategory', 'project', 'group', 'resourceType'],
    fetchData,
  )

  useEffect(() => {
    function onWindowFocus() {
      setTokens([])
      setActiveKind('text')
      setActiveValue('')
      setSelectedIndex(0)
      // Fresh show: require a genuine move before hover takes over selection
      lastPointerRef.current = { x: -1, y: -1 }
      setTimeout(() => inputRef.current?.focus(), 0)
    }
    window.addEventListener('focus', onWindowFocus)
    return () => window.removeEventListener('focus', onWindowFocus)
  }, [])

  // Hover selection: only a real pointer move (changed coordinates) selects the
  // row under the cursor. The synthetic mousemove a browser emits while content
  // scrolls under a stationary pointer carries the same coordinates, so it is
  // filtered here — keyboard navigation is never hijacked by its own scrolling.
  useEffect(() => {
    function onPointerMove(e: MouseEvent) {
      if (e.clientX === lastPointerRef.current.x && e.clientY === lastPointerRef.current.y) return
      lastPointerRef.current = { x: e.clientX, y: e.clientY }
      const list = listRef.current
      if (!list) return
      const idx = [...list.children].findIndex((row) => {
        const b = row.getBoundingClientRect()
        return e.clientY >= b.top && e.clientY < b.bottom && e.clientX >= b.left && e.clientX < b.right
      })
      if (idx < 0) return
      selectionFromHoverRef.current = true
      setSelectedIndex(idx)
    }
    window.addEventListener('mousemove', onPointerMove)
    return () => window.removeEventListener('mousemove', onPointerMove)
  }, [])

  // ── Derived search state ───────────────────────────────────────────────────
  const searchData = useMemo(() => {
    // Filter values are lowercased here so every consumer compares
    // case-insensitively against lowercased names (#Tag matches like #tag)
    const tagFilters = tokens.filter((t) => t.kind === 'tag').map((t) => t.value.toLowerCase())
    const projectFilters = tokens.filter((t) => t.kind === 'project').map((t) => t.value.toLowerCase())
    const groupFilters = tokens.filter((t) => t.kind === 'group').map((t) => t.value.toLowerCase())
    const textTerms = tokens.filter((t) => t.kind === 'text' && t.value.trim()).map((t) => t.value.trim())

    // Include the in-progress chip/text immediately for live filtering
    const v = activeValue.trim()
    if (v) {
      if (activeKind === 'tag') tagFilters.push(v.toLowerCase())
      else if (activeKind === 'project') projectFilters.push(v.toLowerCase())
      else if (activeKind === 'group') groupFilters.push(v.toLowerCase())
      else textTerms.push(v)
    }

    const searchQuery = textTerms.join(' ')
    const hasAnyFilter = tagFilters.length > 0 || projectFilters.length > 0 || groupFilters.length > 0
    const hasSearchText = searchQuery.trim().length > 0
    // Empty state: no committed tokens, no typed value (chip mode with empty value counts as empty)
    const isEmpty = tokens.length === 0 && activeValue === ''

    return { tagFilters, projectFilters, groupFilters, searchQuery, hasAnyFilter, hasSearchText, isEmpty }
  }, [tokens, activeKind, activeValue])

  const terms = useMemo(
    () => searchData.searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean),
    [searchData.searchQuery],
  )

  // For tag chips: a #-token match must surface and highlight its tag exactly
  // like a free-text match does (tagFilters are already lowercase)
  const tagTerms = useMemo(
    () => [...new Set([...terms, ...searchData.tagFilters])],
    [terms, searchData.tagFilters],
  )

  // ── Results ────────────────────────────────────────────────────────────────
  const rawResults: SearchResult[] = useMemo(() => {
    if (!data || searchData.isEmpty) return []
    return searchData.hasSearchText
      ? buildSearchResults(searchData.searchQuery, data)
      : buildAllResourceResults(data)
  }, [data, searchData])

  const results: SearchResult[] = useMemo(() => {
    const { tagFilters, projectFilters, groupFilters, hasAnyFilter } = searchData
    if (!hasAnyFilter) return rawResults
    return rawResults.filter((r) => {
      if (r.kind !== 'resource') return true
      return (
        tagFilters.every((tf) => r.tags.some((tag) => tag.toLowerCase().includes(tf))) &&
        projectFilters.every((pf) => r.projectName.toLowerCase().includes(pf)) &&
        groupFilters.every((gf) => r.groupName.toLowerCase().includes(gf))
      )
    })
  }, [rawResults, searchData])

  const recentResults: SearchResult[] = useMemo(() => {
    if (!data || !searchData.isEmpty) return []
    const projectMap = new Map(data.projects.map((p) => [p.id, p]))
    return data.resources
      .filter((r) => r.lastAccessedAt !== null)
      .sort((a, b) => (b.lastAccessedAt ?? 0) - (a.lastAccessedAt ?? 0))
      .slice(0, overlayResultLimit)
      .map<SearchResultResource>((r) => {
        const typeDef = data.types.find((t) => t.id === r.type)
        const typeColor = typeDef?.color ?? RESOURCE_TYPE_COLORS[r.type] ?? DEFAULT_TYPE_COLOR
        const project = projectMap.get(r.projectId)
        return {
          kind: 'resource',
          id: r.id,
          name: r.name,
          type: r.type,
          typeName: typeDef?.name ?? r.type,
          typeAbbreviation: typeDef?.abbreviation ?? r.type.toUpperCase().slice(0, 3),
          typeColor,
          projectId: r.projectId,
          projectName: project?.name ?? '',
          projectColor: project?.color ?? typeColor,
          groupName: project?.groupName ?? '',
          tags: r.tags.map((t) => t.name),
          lastAccessedAt: r.lastAccessedAt,
          matchedField: null,
          internalFilepath: r.internalFilepath,
          description: r.description,
          contentUrl: extractContentUrl(r, typeDef),
          score: 0,
        }
      })
  }, [data, searchData.isEmpty, overlayResultLimit])

  const displayResults = searchData.isEmpty ? recentResults : results
  const isRecentMode = searchData.isEmpty

  // Identity of the visible set — changes when the actual results change, but
  // NOT when an in-progress term is merely committed to a chip (same results,
  // new array reference). Keying the reset on this keeps the keyboard
  // selection put when navigation locks the term in.
  const resultsSignature = useMemo(
    () => displayResults.map((r) => `${r.kind}-${r.id}`).join('|'),
    [displayResults],
  )

  useEffect(() => {
    setSelectedIndex(0)
    rowRefs.current.clear()
  }, [resultsSignature])

  useEffect(() => {
    // Hover selected this row — it's already under the cursor, so don't scroll
    // the list out from under the mouse.
    if (selectionFromHoverRef.current) {
      selectionFromHoverRef.current = false
      return
    }
    const el = rowRefs.current.get(selectedIndex)
    const container = listRef.current
    if (!el || !container) return
    // getBoundingClientRect gives viewport-relative positions, so the diff is
    // always relative to the container's visible area regardless of offsetParent.
    const elTop = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
    const elBottom = elTop + el.offsetHeight
    const ctBottom = container.scrollTop + container.clientHeight
    if (elBottom > ctBottom) container.scrollTop = elBottom - container.clientHeight
    else if (elTop < container.scrollTop) container.scrollTop = elTop
  }, [selectedIndex])

  // ── Token actions ──────────────────────────────────────────────────────────
  function commitActiveInput() {
    const v = activeValue.trim()
    if (v) setTokens((prev) => [...prev, { kind: activeKind, value: v }])
    setActiveKind('text')
    setActiveValue('')
  }

  // Lock the in-progress term into a chip as soon as the user starts navigating
  // results (Tab/Arrows), so the term no longer sits "live" in the input and the
  // next Enter opens the selected result instead of committing the term.
  // Ref-based: the global keydown handler must read the value at event time, not
  // from a stale render closure.
  function lockInActiveInput() {
    const v = activeValueRef.current.trim()
    if (!v) return
    setTokens((prev) => [...prev, { kind: activeKindRef.current, value: v }])
    setActiveKind('text')
    setActiveValue('')
  }

  function removeToken(index: number) {
    setTokens((prev) => prev.filter((_, i) => i !== index))
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  function navigate(result: SearchResult) {
    let target: OverlayNavTarget | null = null
    if (result.kind === 'resource') {
      target = { kind: 'resource', projectId: result.projectId, resourceId: result.id }
    } else if (result.kind === 'project') {
      target = { kind: 'project', projectId: result.id }
    } else if (result.kind === 'group') {
      target = { kind: 'group', groupId: result.id }
    } else {
      target = { kind: 'tag-category' }
    }
    window.electronAPI.navigateTo(target)
  }

  // ── Navigation key handler (global capture) ────────────────────────────────
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        const escBehavior = useSettingsStore.getState().settings.overlayEscBehavior
        const hasQuery =
          tokensRef.current.length > 0 ||
          activeValueRef.current !== '' ||
          activeKindRef.current !== 'text'
        if (escBehavior === 'clear' && hasQuery) {
          setTokens([])
          setActiveKind('text')
          setActiveValue('')
          setSelectedIndex(0)
          return
        }
        window.electronAPI.hideOverlay()
        return
      }
      if (e.key === 'Tab') {
        e.preventDefault()
        if (displayResults.length === 0) return
        selectionFromHoverRef.current = false
        lockInActiveInput()
        setSelectedIndex((i) =>
          e.shiftKey
            ? (i - 1 + displayResults.length) % displayResults.length
            : (i + 1) % displayResults.length,
        )
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        if (displayResults.length === 0) return
        selectionFromHoverRef.current = false
        lockInActiveInput()
        setSelectedIndex((i) => Math.min(i + 1, displayResults.length - 1))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        if (displayResults.length === 0) return
        selectionFromHoverRef.current = false
        lockInActiveInput()
        setSelectedIndex((i) => Math.max(i - 1, 0))
        return
      }
      if (e.key === 'Enter') {
        // If the user is composing a filter chip, defer to the React input handler
        if (activeValueRef.current.trim() || activeKindRef.current !== 'text') return
        if (displayResults.length === 0) return
        const result = displayResults[selectedIndex]
        // overlayEnterAction swaps which of open/reveal sits on plain Enter
        const swapped = useSettingsStore.getState().settings.overlayEnterAction === 'reveal'
        const wantsReveal = swapped ? !e.shiftKey : e.shiftKey
        if (wantsReveal && result?.kind === 'resource' && result.internalFilepath) {
          window.electronAPI.showInFolder(result.internalFilepath)
          window.electronAPI.hideOverlay()
        } else if (wantsReveal && !swapped) {
          // Shift+Enter on a non-revealable result stays a no-op (current behavior)
        } else {
          // Includes the swapped fallback: Enter opens when reveal is unavailable
          navigate(result)
        }
        return
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayResults, selectedIndex])

  // ── Input key handler ──────────────────────────────────────────────────────
  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Symbol keys switch to the corresponding chip mode (only when value is empty)
    if (activeValue === '' && SYMBOL_TO_KIND[e.key]) {
      e.preventDefault()
      setActiveKind(SYMBOL_TO_KIND[e.key])
      return
    }
    // Enter commits the current token (global handler defers to here when value is present)
    if (e.key === 'Enter') {
      if (activeValue.trim()) {
        e.preventDefault()
        commitActiveInput()
        return
      }
      if (activeKind !== 'text') {
        // Enter on an empty chip input exits chip mode without committing
        e.preventDefault()
        setActiveKind('text')
        return
      }
      // Empty text mode → global handler already handles navigation; nothing to do
      return
    }
    // Comma also commits (kept as an alternative)
    if (e.key === ',') {
      e.preventDefault()
      commitActiveInput()
      return
    }
    // Backspace on empty value: exit chip mode or remove last committed token
    if (e.key === 'Backspace' && activeValue === '') {
      if (activeKind !== 'text') {
        e.preventDefault()
        setActiveKind('text')
        return
      }
      if (tokens.length > 0) {
        e.preventDefault()
        setTokens((prev) => prev.slice(0, -1))
      }
    }
  }

  // ── Active input chip styling ──────────────────────────────────────────────
  const isChipMode = activeKind !== 'text'
  const chipColor = TOKEN_COLOR[activeKind]

  const selectedResult = displayResults[selectedIndex] ?? null

  const inputPlaceholder =
    isChipMode
      ? CHIP_PLACEHOLDER[activeKind]
      : tokens.length === 0
        ? 'Search…'
        : 'Add more…'

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div
      className="flex flex-col h-screen w-screen"
      style={{ backgroundColor: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)' }}
    >
      {/* Search bar */}
      <div
        className="flex items-center gap-1.5 px-3"
        style={{ height: 48, borderBottom: '1px solid var(--clr-border)', flexShrink: 0 }}
      >
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0, color: 'var(--clr-text-muted)' }}>
          <path d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM14 14l-3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>

        {/* Committed chips */}
        {tokens.map((token, i) => (
          <TokenChip key={i} token={token} onRemove={() => removeToken(i)} />
        ))}

        {/* Active input — chip style when in filter mode */}
        <div
          style={{
            flex: 1,
            minWidth: 80,
            display: 'flex',
            alignItems: 'center',
            ...(isChipMode ? {
              borderLeft: `2px solid ${chipColor}`,
              backgroundColor: `color-mix(in srgb, ${chipColor} 6%, transparent)`,
              borderTop: `1px solid color-mix(in srgb, ${chipColor} 21%, transparent)`,
              borderBottom: `1px solid color-mix(in srgb, ${chipColor} 21%, transparent)`,
              borderRight: `1px solid color-mix(in srgb, ${chipColor} 21%, transparent)`,
              borderRadius: '0 3px 3px 0',
              padding: '2px 6px',
            } : {}),
          }}
        >
          {activeKind === 'tag' && (
            <span style={{ color: chipColor, marginRight: 1, flexShrink: 0, fontSize: '0.875rem' }}>#</span>
          )}
          <input
            ref={inputRef}
            value={activeValue}
            onChange={(e) => setActiveValue(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={inputPlaceholder}
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              width: '100%',
              fontSize: '0.875rem',
              color: isChipMode ? `color-mix(in srgb, ${chipColor} var(--chip-text-mix, 30%), var(--clr-text-primary))` : 'var(--clr-text-primary)',
              caretColor: isChipMode ? chipColor : undefined,
            }}
            className="placeholder-gray-500"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      </div>

      {/* Results */}
      <div className="flex flex-col min-h-0" style={{ flex: 1 }}>
        {!data ? (
          <div className="flex items-center justify-center flex-1">
            <span className="text-xs text-gray-500">Loading…</span>
          </div>
        ) : displayResults.length === 0 ? (
          <div className="flex items-center justify-center flex-1">
            <span className="text-xs text-gray-500">
              {!searchData.isEmpty ? 'No results' : 'No recently accessed resources'}
            </span>
          </div>
        ) : (
          <>
            {isRecentMode && (
              <div
                className="px-3 py-1 flex items-center gap-1"
                style={{ borderBottom: '1px solid var(--clr-border-faint)', flexShrink: 0 }}
              >
                <svg width="11" height="11" viewBox="0 0 16 16" fill="none" style={{ color: 'var(--clr-text-muted)' }}>
                  <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M8 5v3.5l2 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <span className="text-micro text-gray-500 uppercase tracking-widest font-medium">Recently Accessed</span>
              </div>
            )}
            <div ref={listRef} className="flex flex-col overflow-y-auto" style={{ flex: 1 }}>
              {displayResults.map((r, i) => (
                <ResultRow
                  key={`${r.kind}-${r.id}`}
                  result={r}
                  terms={terms}
                  tagTerms={tagTerms}
                  selected={selectedIndex === i}
                  onClick={() => navigate(r)}
                  rowRef={(el) => { if (el) rowRefs.current.set(i, el); else rowRefs.current.delete(i) }}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Footer */}
      <div
        className="flex items-center gap-0 px-3"
        style={{
          height: 26,
          borderTop: '1px solid var(--clr-border-faint)',
          flexShrink: 0,
          backgroundColor: 'var(--clr-bg-base)',
        }}
      >
        {/* Filter shortcut hints */}
        {(
          [
            ['!', 'group', TOKEN_COLOR.group],
            ['"', 'project', TOKEN_COLOR.project],
            ['#', 'tag', TOKEN_COLOR.tag],
          ] as [string, string, string][]
        ).map(([sym, label, color]) => (
          <span key={sym} className="flex items-center gap-1 mr-2">
            <kbd
              className="text-micro px-1"
              style={{
                border: `1px solid color-mix(in srgb, ${color} 31%, transparent)`,
                borderRadius: 3,
                color: `color-mix(in srgb, ${color} var(--chip-text-mix, 30%), var(--clr-text-primary))`,
                backgroundColor: `color-mix(in srgb, ${color} 7%, transparent)`,
                fontFamily: 'monospace',
                fontSize: 10,
              }}
            >
              {sym}
            </kbd>
            <span className="text-micro" style={{ color: `color-mix(in srgb, ${color} var(--chip-text-mix, 30%), var(--clr-text-primary))` }}>{label}</span>
          </span>
        ))}

        {/* Divider */}
        <span
          className="flex-shrink-0 mr-2"
          style={{ width: 1, height: 12, backgroundColor: 'var(--clr-border)', opacity: 0.6 }}
        />

        {/* Navigation hints */}
        {(() => {
          const canReveal = selectedResult?.kind === 'resource' && !!selectedResult.internalFilepath
          const swapped = overlayEnterAction === 'reveal'
          const composing = !!activeValue.trim() || activeKind !== 'text'
          const enterLabel = composing ? 'commit' : swapped && canReveal ? 'reveal' : 'open'
          const shiftLabel = swapped ? 'open' : 'reveal'
          const hints: [string, string][] = [
            ['↵', enterLabel],
            ...(canReveal ? [['⇧↵', shiftLabel] as [string, string]] : []),
            ['↑↓', 'nav'],
            ['Esc', 'close'],
          ]
          return hints.map(([key, label]) => (
            <span key={key} className="flex items-center gap-1 mr-2">
              <kbd
                className="text-micro px-1"
                style={{
                  border: '1px solid var(--clr-border)',
                  borderRadius: 3,
                  color: 'var(--clr-text-muted)',
                  backgroundColor: 'var(--clr-bg-elevated)',
                  fontFamily: 'monospace',
                  fontSize: 10,
                }}
              >
                {key}
              </kbd>
              <span className="text-micro text-gray-600">{label}</span>
            </span>
          ))
        })()}

        <span className="flex-1" />
        {displayResults.length > 0 && (
          <span className="text-micro text-gray-600">
            {displayResults.length} result{displayResults.length !== 1 ? 's' : ''}
          </span>
        )}
      </div>
    </div>
  )
}
