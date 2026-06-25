import React, { useRef } from 'react'

interface SearchInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  autoFocus?: boolean
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className = '', autoFocus }: SearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  function handleClear() {
    onChange('')
    inputRef.current?.focus()
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      onChange('')
    }
  }

  return (
    <div className={`relative flex items-center ${className}`}>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="w-full bg-gray-900 border border-gray-700 text-sm text-gray-200 placeholder-gray-600 px-3 py-1.5 focus:outline-none focus:border-gray-500"
        style={{ paddingRight: value ? '28px' : undefined }}
      />
      {value && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClear}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-600 hover:text-gray-400 leading-none text-base"
          tabIndex={-1}
          title="Clear"
        >
          ×
        </button>
      )}
    </div>
  )
}
