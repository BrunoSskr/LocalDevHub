import React, { useEffect, useState } from 'react'
import { api } from '../../utils/ipc'
import type { GlobalIgnoreEntry } from '../../types'

export function GlobalIgnoreList() {
  const [entries, setEntries] = useState<GlobalIgnoreEntry[]>([])
  const [adding, setAdding] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.getGlobalIgnore().then(setEntries)
  }, [])

  async function handleAdd() {
    const pattern = input.trim()
    if (!pattern) return
    if (pattern.includes('/') || pattern.includes('\\') || pattern.includes(' ') || pattern.length > 50) {
      setError('No slashes, spaces, or more than 50 characters')
      return
    }
    const entry = await api.addGlobalIgnore(pattern)
    setEntries((prev) => [...prev, entry].sort((a, b) => a.pattern.localeCompare(b.pattern)))
    setInput('')
    setAdding(false)
    setError('')
  }

  async function handleRemove(id: string) {
    if (entries.length <= 1) {
      setError('Keep at least one entry in the global ignore list.')
      return
    }
    await api.removeGlobalIgnore(id)
    setEntries((prev) => prev.filter((e) => e.id !== id))
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold text-gray-100 mb-1">Global ignore list</h3>
        <p className="text-xs text-gray-500">These folders are never watched in any project.</p>
      </div>

      <div className="flex flex-col gap-0.5">
        {entries.map((e) => (
          <div key={e.id} className="flex items-center justify-between px-3 py-1.5 bg-gray-800">
            <span className="text-xs text-gray-200 font-mono">{e.pattern}</span>
            <button
              onClick={() => handleRemove(e.id)}
              className="text-gray-500 hover:text-red-400 text-base leading-none ml-3"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {error && <p className="text-xs text-red-400">{error}</p>}

      {adding ? (
        <div className="flex flex-col gap-2">
          <input
            autoFocus
            value={input}
            onChange={(e) => { setInput(e.target.value); setError('') }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAdd()
              if (e.key === 'Escape') { setAdding(false); setError('') }
            }}
            className="bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 font-mono focus:outline-none focus:border-blue-400"
            placeholder="node_modules"
          />
          <div className="flex gap-2">
            <button onClick={handleAdd} className="text-xs px-2 py-1 btn-primary">
              Add
            </button>
            <button
              onClick={() => { setAdding(false); setError('') }}
              className="text-xs px-2 py-1 text-gray-400 hover:text-gray-100"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            onClick={() => setAdding(true)}
            className="text-xs text-blue-400 hover:text-blue-300"
          >
            + Add pattern
          </button>
          <p className="text-micro text-gray-400 mt-1">Changes apply when the watcher is restarted.</p>
        </div>
      )}
    </div>
  )
}
