import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { SearchChip } from '../../store/uiStore'

export interface ProjectSearchBarHandle {
  focusAndAppend: (char: string) => void
}

export interface SearchTerms {
  phrase: string[]
  tag: string[]
}

interface Props {
  initialValue: string
  initialChips?: SearchChip[]
  resourceTags?: { id: string; name: string }[]
  onTermsChange: (terms: SearchTerms) => void
  onDismiss: () => void
  onStateChange?: (chips: SearchChip[], inputText: string) => void
  placeholder?: string
}

export const ProjectSearchBar = forwardRef<ProjectSearchBarHandle, Props>(
  function ProjectSearchBar({ initialValue, initialChips, resourceTags = [], onTermsChange, onDismiss, onStateChange, placeholder }, ref) {
    const [chips, setChips] = useState<SearchChip[]>(() => initialChips ?? [])
    const [inputValue, setInputValue] = useState(initialValue)
    const onStateChangeRef = useRef(onStateChange)
    onStateChangeRef.current = onStateChange
    const [tabSuggestions, setTabSuggestions] = useState<string[]>([])
    const [tabCursor, setTabCursor] = useState(-1)
    const [preTabInput, setPreTabInput] = useState('')
    const [isFocused, setIsFocused] = useState(false)
    const [focusedChipIdx, setFocusedChipIdx] = useState(-1)
    const [hoveredChipIdx, setHoveredChipIdx] = useState(-1)
    const inputRef = useRef<HTMLInputElement>(null)
    const chipRefs = useRef<Array<HTMLSpanElement | null>>([])
    const suggestionRefs = useRef<Array<HTMLButtonElement | null>>([])

    useEffect(() => {
      inputRef.current?.focus()
    }, [])

    useEffect(() => {
      if (tabCursor < 0) return
      suggestionRefs.current[tabCursor]?.scrollIntoView({ block: 'nearest' })
    }, [tabCursor])

    useImperativeHandle(ref, () => ({
      focusAndAppend(char: string) {
        setInputValue((prev) => prev + char)
        inputRef.current?.focus()
      },
    }))

    const lockedTagNames = chips.filter((c) => c.type === 'tag').map((c) => c.value)

    // A leading "#" puts the input in tag-search mode: the remainder is matched
    // against tag names and committed as a tag chip (not a phrase). Mirrors the
    // overlay's "#" syntax and the "#tag" hint already shown in the suggestions.
    const tagMode = inputValue.startsWith('#')
    const queryText = tagMode ? inputValue.slice(1) : inputValue

    const rawSuggestions = useMemo(() => {
      const lower = queryText.toLowerCase()
      // In tag mode show the full tag list even before any letters are typed.
      if (!lower && !tagMode) return []
      return resourceTags
        .map((t) => t.name)
        .filter((n) => n.toLowerCase().includes(lower) && !lockedTagNames.includes(n))
        .slice(0, 8)
    }, [resourceTags, queryText, tagMode, lockedTagNames])

    const displaySuggestions = tabCursor >= 0 ? tabSuggestions : rawSuggestions

    useEffect(() => {
      const liveTag = tagMode ? queryText.trim().toLowerCase() : ''
      const phrase = [
        ...chips.filter((c) => c.type === 'phrase').map((c) => c.value.toLowerCase().trim()),
        ...(!tagMode && inputValue.trim() ? [inputValue.trim().toLowerCase()] : []),
      ].filter(Boolean)
      const tag = [
        ...chips.filter((c) => c.type === 'tag').map((c) => c.value.toLowerCase().trim()),
        ...(liveTag ? [liveTag] : []),
      ].filter(Boolean)
      onTermsChange({ phrase, tag })
    }, [chips, inputValue])

    useEffect(() => {
      onStateChangeRef.current?.(chips, inputValue)
    }, [chips, inputValue])

    function exitTabMode() {
      setTabCursor(-1)
      setTabSuggestions([])
      setPreTabInput('')
    }

    // Cycle the highlighted suggestion. The input shows it with a leading "#" so
    // the user sees a tag is being searched; `tabSuggestions` keeps the bare name
    // used to build the tag chip on Enter.
    function moveTabCursor(idx: number, list: string[]) {
      setTabCursor(idx)
      setInputValue('#' + list[idx])
    }

    function addTagChip(tag: string) {
      setChips((prev) =>
        prev.some((c) => c.type === 'tag' && c.value === tag)
          ? prev
          : [...prev, { type: 'tag', value: tag }],
      )
      setInputValue('')
      exitTabMode()
    }

    function addPhraseChip(phrase: string) {
      if (!phrase.trim()) return
      setChips((prev) =>
        prev.some((c) => c.type === 'phrase' && c.value === phrase)
          ? prev
          : [...prev, { type: 'phrase', value: phrase }],
      )
      setInputValue('')
      exitTabMode()
    }

    function removeChip(i: number) {
      setChips((prev) => prev.filter((_, idx) => idx !== i))
    }

    function handleChipKeyDown(e: React.KeyboardEvent<HTMLSpanElement>, i: number) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (i > 0) chipRefs.current[i - 1]?.focus()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (i < chips.length - 1) {
          chipRefs.current[i + 1]?.focus()
        } else {
          inputRef.current?.focus()
        }
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        e.nativeEvent.stopPropagation()
        removeChip(i)
        if (i > 0) {
          setTimeout(() => chipRefs.current[i - 1]?.focus(), 0)
        } else {
          inputRef.current?.focus()
        }
      }
    }

    function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
      const raw = e.target.value
      // Don't comma-split in tag mode — a "#" query is a single tag name.
      if (raw.startsWith('#') || !raw.includes(',')) {
        setInputValue(raw)
        if (tabCursor >= 0) exitTabMode()
        return
      }
      const parts = raw.split(',')
      const newPhrases = parts.slice(0, -1).map((p) => p.trim()).filter(Boolean)
      for (const phrase of newPhrases) addPhraseChip(phrase)
      setInputValue(parts[parts.length - 1])
      exitTabMode()
    }

    function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
      // Arrow key navigation — only active when the dropdown is open
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (displaySuggestions.length === 0) return
        e.preventDefault()
        const isDown = e.key === 'ArrowDown'
        if (tabCursor === -1) {
          if (rawSuggestions.length === 0) return
          setTabSuggestions(rawSuggestions)
          setPreTabInput(inputValue)
          moveTabCursor(isDown ? 0 : rawSuggestions.length - 1, rawSuggestions)
        } else if (isDown) {
          moveTabCursor((tabCursor + 1) % tabSuggestions.length, tabSuggestions)
        } else {
          moveTabCursor((tabCursor - 1 + tabSuggestions.length) % tabSuggestions.length, tabSuggestions)
        }
        return
      }

      if (e.key === 'ArrowLeft') {
        const input = inputRef.current
        if (input && input.selectionStart === 0 && chips.length > 0) {
          e.preventDefault()
          const idx = chips.length - 1
          chipRefs.current[idx]?.focus()
        }
        return
      }

      if (e.key === 'Tab') {
        e.preventDefault()
        if (tabCursor === -1) {
          if (rawSuggestions.length === 0) return
          setTabSuggestions(rawSuggestions)
          setPreTabInput(inputValue)
          moveTabCursor(e.shiftKey ? rawSuggestions.length - 1 : 0, rawSuggestions)
        } else if (e.shiftKey) {
          moveTabCursor((tabCursor - 1 + tabSuggestions.length) % tabSuggestions.length, tabSuggestions)
        } else {
          moveTabCursor((tabCursor + 1) % tabSuggestions.length, tabSuggestions)
        }
      } else if (e.key === 'Enter') {
        if (tabCursor >= 0 && tabSuggestions.length > 0) {
          addTagChip(tabSuggestions[tabCursor])
        } else if (tagMode && queryText.trim()) {
          addTagChip(queryText.trim().toLowerCase())
        } else if (inputValue.trim()) {
          addPhraseChip(inputValue.trim())
        }
      } else if (e.key === 'Backspace' && inputValue === '' && chips.length > 0) {
        setChips((prev) => prev.slice(0, -1))
        exitTabMode()
      } else if (e.key === 'Escape') {
        if (tabCursor >= 0) {
          setInputValue(preTabInput)
          exitTabMode()
        } else {
          onDismiss()
        }
      }
    }

    function handleClear() {
      setChips([])
      setInputValue('')
      exitTabMode()
      onDismiss()
    }

    const hasContent = chips.length > 0 || inputValue !== ''

    return (
      <div className="relative">
        <div
          className="flex items-center bg-gray-900 border border-gray-600 focus-within:border-blue-400 px-3 h-9 gap-1.5 overflow-hidden cursor-text"
          style={{ borderRadius: 'var(--border-radius-md)' }}
          onClick={() => inputRef.current?.focus()}
        >
          <svg
            className="w-4 h-4 text-gray-400 flex-shrink-0"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <circle cx="11" cy="11" r="8" strokeWidth="2" />
            <path d="M21 21l-4.35-4.35" strokeWidth="2" strokeLinecap="round" />
          </svg>

          {chips.map((chip, i) => (
            <span
              key={i}
              ref={(el) => { chipRefs.current[i] = el }}
              tabIndex={-1}
              className={`relative flex-shrink-0 text-xs px-1.5 py-0.5 whitespace-nowrap cursor-default ${
                chip.type === 'tag'
                  ? 'text-purple-200 bg-purple-900 border border-purple-500'
                  : 'text-gray-200 bg-gray-700 border border-gray-500'
              } ${focusedChipIdx === i ? 'outline outline-1 outline-blue-400' : ''}`}
              style={{ borderRadius: 'var(--border-radius-sm)' }}
              onFocus={() => setFocusedChipIdx(i)}
              onBlur={() => setFocusedChipIdx(-1)}
              onKeyDown={(e) => handleChipKeyDown(e, i)}
              onMouseEnter={() => setHoveredChipIdx(i)}
              onMouseLeave={() => setHoveredChipIdx(-1)}
            >
              {chip.type === 'tag' ? `#${chip.value}` : chip.value}
              <button
                tabIndex={-1}
                className="absolute right-0.5 top-1/2 leading-none text-gray-300 hover:text-white"
                style={{
                  fontSize: '12px',
                  lineHeight: 1,
                  transform: 'translateY(-50%)',
                  opacity: hoveredChipIdx === i || focusedChipIdx === i ? 1 : 0,
                  pointerEvents: hoveredChipIdx === i || focusedChipIdx === i ? 'auto' : 'none',
                }}
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); removeChip(i) }}
              >
                ×
              </button>
            </span>
          ))}

          <input
            ref={inputRef}
            value={inputValue}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onFocus={() => setIsFocused(true)}
            onBlur={() => {
              setIsFocused(false)
              if (tagMode) {
                if (queryText.trim()) addTagChip(queryText.trim().toLowerCase())
              } else if (inputValue.trim()) {
                addPhraseChip(inputValue.trim())
              }
            }}
            placeholder={hasContent ? '' : (placeholder ?? 'Search…')}
            className="flex-1 min-w-[4rem] bg-transparent text-sm focus:outline-none text-gray-100 placeholder-gray-500"
          />

          {hasContent && (
            <button
              onMouseDown={(e) => { e.preventDefault(); handleClear() }}
              className="flex-shrink-0 text-gray-500 hover:text-gray-300 text-xl leading-none ml-1"
              title="Clear search"
            >
              ×
            </button>
          )}
        </div>

        {isFocused && displaySuggestions.length > 0 && (
          <div className="absolute top-full left-0 right-0 bg-gray-800 border border-gray-600 border-t-0 z-50 max-h-40 overflow-y-auto [scrollbar-gutter:stable]" style={{ borderRadius: '0 0 var(--border-radius-md) var(--border-radius-md)' }}>
            {displaySuggestions.map((tag, i) => (
              <button
                key={tag}
                ref={(el) => { suggestionRefs.current[i] = el }}
                className={`w-full text-left px-3 py-1.5 text-xs ${
                  tabCursor === i
                    ? 'bg-blue-700 text-white'
                    : 'text-gray-300 hover:bg-gray-700'
                }`}
                onMouseDown={(e) => { e.preventDefault(); addTagChip(tag) }}
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  },
)
