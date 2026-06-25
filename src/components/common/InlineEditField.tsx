import React, { useEffect, useRef, useState } from 'react'

interface TextFieldProps {
  value: string
  onSave: (v: string) => Promise<void>
  placeholder?: string
  textClass?: string
  mono?: boolean
  required?: boolean
  truncate?: boolean
}

export function InlineTextField({
  value,
  onSave,
  placeholder = 'Click to edit…',
  textClass = 'text-xs text-gray-300',
  mono = false,
  required = false,
  truncate = false,
}: TextFieldProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => { if (!isEditing) setDraft(value) }, [value, isEditing])
  useEffect(() => {
    if (isEditing) { ref.current?.focus(); ref.current?.select() }
  }, [isEditing])

  const isDirty = draft !== value

  async function handleBlur() {
    const trimmed = draft.trim()
    setIsEditing(false)
    if (required && !trimmed) { setDraft(value); return }
    if (trimmed !== value.trim()) await onSave(trimmed)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { setDraft(value); setIsEditing(false) }
    else if (e.key === 'Enter') { e.preventDefault(); ref.current?.blur() }
  }

  if (isEditing) {
    return (
      <input
        ref={ref}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        className={`w-full bg-gray-800 px-2 py-0.5 focus:outline-none ${
          isDirty ? 'border border-blue-500' : 'border border-gray-600'
        } ${textClass} ${mono ? 'font-mono' : ''}`}
      />
    )
  }

  return (
    <div
      onClick={() => setIsEditing(true)}
      title="Click to edit"
      className={`px-2 py-0.5 -mx-2 cursor-text rounded-sm hover:bg-white/5 transition-none ${textClass} ${
        mono ? 'font-mono' : ''
      } ${truncate ? 'truncate' : ''}`}
    >
      {value || <span style={{ fontSize: '13px', color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>{placeholder}</span>}
    </div>
  )
}

interface TextAreaProps {
  value: string
  onSave: (v: string) => Promise<void>
  placeholder?: string
  rows?: number
}

export function InlineTextArea({
  value,
  onSave,
  placeholder = 'Click to edit…',
  rows = 3,
}: TextAreaProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { if (!isEditing) setDraft(value) }, [value, isEditing])
  useEffect(() => {
    if (isEditing && ref.current) {
      ref.current.focus()
      grow(ref.current)
    }
  }, [isEditing])

  function grow(el: HTMLTextAreaElement) {
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }

  const isDirty = draft !== value

  async function handleBlur() {
    setIsEditing(false)
    if (draft !== value) await onSave(draft)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { setDraft(value); setIsEditing(false) }
  }

  if (isEditing) {
    return (
      <textarea
        ref={ref}
        value={draft}
        onChange={(e) => { setDraft(e.target.value); grow(e.target) }}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        rows={rows}
        className={`w-full bg-gray-800 px-2 py-0.5 text-xs text-gray-200 focus:outline-none resize-none overflow-hidden ${
          isDirty ? 'border border-blue-500' : 'border border-gray-600'
        }`}
        style={{ borderRadius: 'var(--border-radius-md)' }}
      />
    )
  }

  return (
    <div
      onClick={() => setIsEditing(true)}
      title="Click to edit"
      className="px-2 py-0.5 -mx-2 cursor-text rounded-sm hover:bg-white/5 transition-none whitespace-pre-wrap"
      style={{ fontSize: '13px', color: 'var(--color-text-primary)' }}
    >
      {value || <span style={{ fontSize: '13px', color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>{placeholder}</span>}
    </div>
  )
}
