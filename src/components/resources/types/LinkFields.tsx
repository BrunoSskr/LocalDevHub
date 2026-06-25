import React from 'react'

interface Props {
  content: string
  onChange: (v: string) => void
  error: string
}

export function LinkFields({ content, onChange, error }: Props) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">URL</label>
      <input
        value={content}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
        placeholder="https://…"
      />
      {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
    </div>
  )
}
