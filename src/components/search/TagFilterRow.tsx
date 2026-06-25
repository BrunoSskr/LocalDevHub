import React from 'react'
import type { Tag } from '../../types'

interface Props {
  tags: Tag[]
  activeTagIds: string[]
  onToggle: (tagId: string) => void
  totalCount: number
}

export function TagFilterRow({ tags, activeTagIds, onToggle, totalCount }: Props) {
  if (tags.length === 0) return null

  const extra = totalCount - tags.length

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="text-xs text-gray-500">Tags:</span>
      {tags.map((tag) => {
        const active = activeTagIds.includes(tag.id)
        return (
          <button
            key={tag.id}
            onClick={() => onToggle(tag.id)}
            className={`text-xs px-2 py-0.5 border transition-none ${
              active
                ? 'bg-blue-900 border-blue-500 text-blue-200'
                : 'bg-gray-800 border-gray-600 text-gray-400 hover:border-gray-400 hover:text-gray-300'
            }`}
          >
            #{tag.name}
          </button>
        )
      })}
      {extra > 0 && <span className="text-xs text-gray-500">+{extra} more</span>}
    </div>
  )
}
