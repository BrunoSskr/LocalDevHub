import React from 'react'
import { NoteEditor } from '../NoteEditor'

interface Props {
  content: string
  onChange: (v: string) => void
}

export function NoteFields({ content, onChange }: Props) {
  return (
    <div>
      <label className="block text-xs text-gray-400 mb-1">Content</label>
      <NoteEditor content={content} onChange={onChange} />
    </div>
  )
}
