import React, { useState, useRef, useEffect, KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTagsInUse } from '../../store/tagCatalogStore'

interface Props {
  value: string[]
  onChange: (tags: string[]) => void
  /** If provided, use these strings as suggestions (prop mode: no normalization, absolute dropdown, no auto-focus). */
  allTags?: string[]
  placeholder?: string
  /** 'blue' renders chips with the blue watcher-card style from the mockup */
  chipVariant?: 'blue'
}

function normalise(raw: string): string {
  // Tags are displayed with a leading "#", so users sometimes type one too. Strip
  // any leading "#"/whitespace so "#test tag" becomes "test-tag", never "##test-tag".
  return raw.toLowerCase().replace(/^[\s#]+/, '').replace(/\s+/g, '-').slice(0, 32)
}

export function TagInput({ value, onChange, allTags: propTags, placeholder, chipVariant }: Props) {
  const storeTags = useTagsInUse()
  const isPropMode = propTags !== undefined
  const allTagNames = isPropMode ? propTags : storeTags.map((t) => t.name)

  const [input, setInput] = useState('')
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(-1)
  const [focusedChipIdx, setFocusedChipIdx] = useState(-1)
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number; width: number } | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const chipRefs = useRef<Array<HTMLSpanElement | null>>([])
  const containerRef = useRef<HTMLDivElement>(null)
  const suggestionRefs = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(() => {
    if (!isPropMode) inputRef.current?.focus()
  }, [isPropMode])

  useEffect(() => {
    if (cursor < 0) return
    suggestionRefs.current[cursor]?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  const matchInput = isPropMode ? input.toLowerCase() : normalise(input)
  const suggestions = matchInput
    ? allTagNames.filter((name) => name.toLowerCase().includes(matchInput) && !value.includes(name)).slice(0, 8)
    : []

  useEffect(() => { setCursor(-1) }, [input])

  useEffect(() => {
    if (isPropMode || !open || suggestions.length === 0) {
      setDropdownPos(null)
      return
    }
    const el = containerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    setDropdownPos({ top: rect.bottom + 2, left: rect.left, width: rect.width })
  }, [isPropMode, open, suggestions.length])

  function add(name: string) {
    const n = isPropMode ? name.trim() : normalise(name)
    if (!n || value.includes(n)) return
    onChange([...value, n])
    setInput('')
    setOpen(false)
  }

  function remove(name: string) {
    onChange(value.filter((t) => t !== name))
  }

  function removeByIndex(i: number) {
    onChange(value.filter((_, idx) => idx !== i))
  }

  function handleChipKeyDown(e: KeyboardEvent<HTMLSpanElement>, i: number) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      if (i > 0) chipRefs.current[i - 1]?.focus()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      if (i < value.length - 1) {
        chipRefs.current[i + 1]?.focus()
      } else {
        inputRef.current?.focus()
      }
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      e.nativeEvent.stopPropagation()
      removeByIndex(i)
      setTimeout(() => {
        if (i > 0) chipRefs.current[i - 1]?.focus()
        else inputRef.current?.focus()
      }, 0)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowLeft') {
      const inp = inputRef.current
      if (inp && inp.selectionStart === 0 && value.length > 0) {
        e.preventDefault()
        chipRefs.current[value.length - 1]?.focus()
        return
      }
    }
    if (e.key === 'Tab' && open && suggestions.length > 0) {
      e.preventDefault()
      if (e.shiftKey) {
        setCursor((c) => (c <= 0 ? suggestions.length - 1 : c - 1))
      } else {
        setCursor((c) => (c >= suggestions.length - 1 ? 0 : c + 1))
      }
    } else if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      e.stopPropagation()
      if (cursor >= 0) {
        add(suggestions[cursor])
      } else if (input.trim()) {
        add(input)
      }
    } else if (e.key === 'Backspace' && input === '') {
      onChange(value.slice(0, -1))
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setCursor((c) => Math.min(c + 1, suggestions.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setCursor((c) => Math.max(c - 1, -1))
    } else if (e.key === 'Escape') {
      setOpen(false)
      setCursor(-1)
    }
  }

  const defaultPlaceholder = isPropMode ? 'Add labels…' : 'Add tags…'

  const dropdownContent = open && suggestions.length > 0 ? (
    <div
      className="bg-gray-800 border border-gray-600 max-h-[180px] overflow-y-auto [scrollbar-gutter:stable]"
      style={{ borderRadius: 'var(--border-radius-md)' }}
    >
      {suggestions.map((name, i) => (
        <button
          key={name}
          ref={(el) => { suggestionRefs.current[i] = el }}
          type="button"
          onMouseDown={() => add(name)}
          className={`w-full text-left px-3 py-1.5 text-sm ${
            i === cursor ? 'bg-gray-700 text-gray-100' : 'text-gray-300 hover:bg-gray-700'
          }`}
        >
          {isPropMode ? name : `#${name}`}
        </button>
      ))}
    </div>
  ) : null

  return (
    <div ref={containerRef} className="relative">
      <div
        className="flex flex-wrap gap-1 bg-gray-900 border border-gray-600 focus-within:border-blue-400 px-2 py-1.5 min-h-[34px] cursor-text"
        style={{ borderRadius: 'var(--border-radius-md)' }}
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((tag, i) => (
          <span
            key={tag}
            ref={(el) => { chipRefs.current[i] = el }}
            tabIndex={-1}
            className={`inline-flex items-center gap-1 flex-shrink-0 select-none cursor-default ${focusedChipIdx === i ? 'outline outline-1 outline-blue-400' : ''}`}
            style={chipVariant === 'blue' ? {
              fontSize: 10,
              color: 'color-mix(in srgb, var(--clr-accent-info) var(--chip-text-mix, 30%), var(--clr-text-primary))',
              backgroundColor: 'color-mix(in srgb, var(--clr-accent-info) 10%, transparent)',
              border: '1px solid color-mix(in srgb, var(--clr-accent-info) 25%, transparent)',
              padding: '2px 7px',
              borderRadius: 3,
            } : {
              fontSize: 10,
              color: 'var(--clr-text-micro)',
              backgroundColor: 'color-mix(in srgb, var(--clr-bg-elevated) 25%, transparent)',
              border: '1px solid color-mix(in srgb, var(--clr-border-faint) 45%, transparent)',
              padding: '1px 6px',
              borderRadius: 'var(--border-radius-sm)',
            }}
            onFocus={() => setFocusedChipIdx(i)}
            onBlur={() => setFocusedChipIdx(-1)}
            onKeyDown={(e) => handleChipKeyDown(e, i)}
          >
            <span>{isPropMode ? tag : `#${tag}`}</span>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => { e.preventDefault(); remove(tag) }}
              aria-label="Remove tag"
              className="ml-0.5 leading-none text-gray-500 hover:text-red-400 transition-colors"
              style={{ fontSize: '11px' }}
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          className="flex-1 bg-transparent text-sm text-gray-100 focus:outline-none min-w-[80px]"
          placeholder={value.length === 0 ? (placeholder ?? defaultPlaceholder) : ''}
        />
      </div>
      {!isPropMode && dropdownPos && dropdownContent && createPortal(
        <div style={{ position: 'fixed', top: dropdownPos.top, left: dropdownPos.left, width: dropdownPos.width, zIndex: 9999 }}>
          {dropdownContent}
        </div>,
        document.body,
      )}
      {isPropMode && dropdownContent && (
        <div className="absolute z-50 left-0 right-0 top-full mt-0.5">
          {dropdownContent}
        </div>
      )}
    </div>
  )
}
