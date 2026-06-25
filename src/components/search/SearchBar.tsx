import React, { useEffect, useRef, useState, useCallback } from 'react'

interface Props {
  onTermsChange: (terms: string[]) => void
  onFocus?: () => void
  mode?: 'AND' | 'OR'
  onModeToggle?: () => void
}

export function SearchBar({ onTermsChange, onFocus, mode, onModeToggle }: Props) {
  const [chips, setChips] = useState<string[]>([])
  const [inputValue, setInputValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // Keep a stable ref to onTermsChange to avoid stale closure in notify
  const onTermsChangeRef = useRef(onTermsChange)
  useEffect(() => { onTermsChangeRef.current = onTermsChange })

  // Notify parent whenever chips or inputValue changes
  useEffect(() => {
    onTermsChangeRef.current([...chips, inputValue.trim()].filter(Boolean))
  }, [chips, inputValue])

  // Ctrl+K global shortcut focuses the text input
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
        onFocus?.()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onFocus])

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    if (!raw.includes(',')) {
      setInputValue(raw)
      return
    }
    // Split on commas: all segments except the last become new chips
    const parts = raw.split(',')
    const newChips = parts.slice(0, -1).map((p) => p.trim()).filter(Boolean)
    const newInput = parts[parts.length - 1]
    setChips((prev) => [...prev, ...newChips])
    setInputValue(newInput)
  }, [])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && inputValue === '' && chips.length > 0) {
      e.preventDefault()
      const lastChip = chips[chips.length - 1]
      setChips((prev) => prev.slice(0, -1))
      setInputValue(lastChip)
    }
  }, [inputValue, chips])

  const hasContent = chips.length > 0 || inputValue !== ''

  return (
    <div className="flex items-center gap-2">
      <div
        className="flex-1 flex items-center bg-gray-900 border border-gray-600 focus-within:border-blue-400 px-3 h-9 gap-1.5 overflow-hidden cursor-text"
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
            className="flex-shrink-0 text-xs text-gray-200 bg-gray-700 border border-gray-500 px-2 py-0.5 whitespace-nowrap"
          >
            {chip}
          </span>
        ))}

        <input
          ref={inputRef}
          value={inputValue}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder={hasContent ? '' : 'Search resources, tags, descriptions… (comma to separate terms)'}
          className="flex-1 min-w-[4rem] bg-transparent text-sm focus:outline-none text-gray-100 placeholder-gray-500"
        />
      </div>

      {mode !== undefined && onModeToggle && (
        <button
          onClick={onModeToggle}
          title={mode === 'AND' ? 'AND mode: all terms must match' : 'OR mode: any term matches'}
          className={`text-xs px-2.5 h-9 border flex-shrink-0 font-mono font-semibold transition-none ${
            mode === 'OR'
              ? 'bg-blue-900/50 border-blue-500 text-blue-300 hover:border-blue-400'
              : 'bg-gray-700 border-gray-600 text-gray-400 hover:border-gray-400 hover:text-gray-200'
          }`}
        >
          {mode}
        </button>
      )}

      <span className="text-xs text-gray-500 bg-gray-700 px-2 py-1 border border-gray-600 flex-shrink-0">
        Ctrl+K
      </span>
    </div>
  )
}
