import React, { useRef, useState } from 'react'

interface Props {
  values: string[]
  onChange: (v: string[]) => void
  placeholder?: string
}

export function ChipList({ values, onChange, placeholder }: Props) {
  const [input, setInput] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  function add(raw: string) {
    const trimmed = raw.trim()
    if (!trimmed || values.includes(trimmed)) { setInput(''); return }
    onChange([...values, trimmed])
    setInput('')
  }

  return (
    <div
      className="flex flex-wrap gap-1 items-center bg-gray-900 border border-gray-700 focus-within:border-gray-500 px-1.5 py-1 min-h-[28px] cursor-text"
      style={{ borderRadius: 'var(--border-radius-md)' }}
      onClick={() => inputRef.current?.focus()}
    >
      {values.map((v) => (
        <span
          key={v}
          className="flex items-center gap-0.5 text-micro px-1.5 leading-[18px] bg-gray-700 text-gray-300 border border-gray-600"
          style={{ borderRadius: 'var(--border-radius-sm)' }}
        >
          {v}
          <button
            type="button"
            onMouseDown={(e) => { e.preventDefault(); onChange(values.filter((x) => x !== v)) }}
            className="text-gray-500 hover:text-gray-200 ml-0.5"
          >
            ×
          </button>
        </span>
      ))}
      <input
        ref={inputRef}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(input) }
          else if (e.key === 'Backspace' && input === '' && values.length > 0) onChange(values.slice(0, -1))
        }}
        onBlur={() => { if (input.trim()) add(input) }}
        placeholder={values.length === 0 ? placeholder : undefined}
        className="flex-1 min-w-[60px] bg-transparent text-micro text-gray-300 placeholder-gray-600 focus:outline-none"
      />
    </div>
  )
}
