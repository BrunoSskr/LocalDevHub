import React, { useState } from 'react'
import type { ResourceTypeDefinition } from '../../types'

interface Props {
  value: string
  types: ResourceTypeDefinition[]
  onChange: (id: string) => void
  placeholder?: string
  allowNone?: boolean
  noneLabel?: string
  className?: string
}

export function TypeDropdown({
  value,
  types,
  onChange,
  placeholder = 'Select type…',
  allowNone = false,
  noneLabel = 'None (unassigned)',
  className = '',
}: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const builtins = types.filter((t) => t.isBuiltin && t.id !== 'unassigned')
  const customs = types.filter((t) => !t.isBuiltin)

  function filter(list: ResourceTypeDefinition[]) {
    if (!query) return list
    return list.filter((t) => t.name.toLowerCase().includes(query.toLowerCase()))
  }

  const filteredBuiltins = filter(builtins)
  const filteredCustoms = filter(customs)
  const selected = value ? types.find((t) => t.id === value) : null

  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-left focus:outline-none hover:border-gray-400"
      >
        {selected ? (
          <>
            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: selected.color }} />
            <span className="text-gray-100 flex-1 truncate">{selected.name}</span>
          </>
        ) : (
          <span className="text-gray-500 flex-1 truncate">{placeholder}</span>
        )}
        <span className="text-gray-500 text-xs flex-shrink-0">▾</span>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute z-50 left-0 right-0 top-full mt-0.5 bg-gray-800 border border-gray-600 shadow-lg min-w-[160px]">
            <div className="p-1.5 border-b border-gray-700">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search types…"
                className="w-full bg-gray-900 border border-gray-600 px-2 py-1 text-xs text-gray-100 focus:outline-none focus:border-blue-400"
              />
            </div>
            <div className="max-h-[220px] overflow-y-auto [scrollbar-gutter:stable]">
              {allowNone && (
                <button
                  type="button"
                  onClick={() => { onChange(''); setOpen(false); setQuery('') }}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left ${
                    !value ? 'bg-gray-700 text-gray-100' : 'text-gray-400 hover:bg-gray-700'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full flex-shrink-0 bg-gray-600" />
                  {noneLabel}
                </button>
              )}
              {allowNone && (filteredBuiltins.length > 0 || filteredCustoms.length > 0) && (
                <div className="border-t border-gray-700 mx-2 my-1" />
              )}
              {filteredBuiltins.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => { onChange(t.id); setOpen(false); setQuery('') }}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left ${
                    t.id === value ? 'bg-gray-700 text-gray-100' : 'text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: t.color }} />
                  {t.name}
                </button>
              ))}
              {filteredBuiltins.length > 0 && filteredCustoms.length > 0 && (
                <div className="border-t border-gray-700 mx-2 my-1" />
              )}
              {filteredCustoms.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => { onChange(t.id); setOpen(false); setQuery('') }}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left ${
                    t.id === value ? 'bg-gray-700 text-gray-100' : 'text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: t.color }} />
                  {t.name}
                </button>
              ))}
              {filteredBuiltins.length === 0 && filteredCustoms.length === 0 && (
                <p className="text-xs text-gray-500 px-3 py-2">No types found</p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
