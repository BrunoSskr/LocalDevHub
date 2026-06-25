import React from 'react'
import { api } from '../../../utils/ipc'

export interface LinkedPath {
  path: string
  kind: 'file' | 'folder'
  missing?: boolean
}

interface Props {
  paths: LinkedPath[]
  onChange: (paths: LinkedPath[]) => void
}

function truncateLeft(s: string, max = 44): string {
  return s.length > max ? '…' + s.slice(-(max - 1)) : s
}

function openLinkedPath(lp: LinkedPath) {
  if (lp.kind === 'folder') api.showInFolder(lp.path)
  else api.openPath(lp.path)
}

export function LinkedPathsField({ paths, onChange }: Props) {
  async function addFile() {
    const p = await api.selectFile()
    if (p) onChange([...paths, { path: p, kind: 'file' }])
  }

  async function addFolder() {
    const p = await api.selectFolder()
    if (p) onChange([...paths, { path: p, kind: 'folder' }])
  }

  function remove(idx: number) {
    onChange(paths.filter((_, i) => i !== idx))
  }

  async function updateMissingPath(idx: number) {
    const p = await api.selectFile()
    if (!p) return
    const updated = paths.map((lp, i) =>
      i === idx ? { path: p, kind: lp.kind } : lp,
    )
    onChange(updated)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label className="block text-xs text-gray-400">
        Linked files / folders <span className="text-gray-400">(optional)</span>
      </label>

      {paths.length > 0 && (
        <div className="flex flex-col gap-1">
          {paths.map((lp, i) =>
            lp.missing ? (
              <div
                key={i}
                className="flex flex-col gap-1.5 bg-red-950/30 border border-red-800 px-2 py-1.5"
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-red-400 text-xs leading-none">⚠</span>
                  <span className="text-xs text-red-300 font-medium">File not found</span>
                </div>
                <span className="text-micro font-mono text-gray-500 break-all leading-relaxed">
                  {lp.path}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateMissingPath(i)}
                    className="text-xs text-gray-300 hover:text-blue-400 px-2 py-0.5 border border-gray-600 hover:border-blue-600"
                  >
                    Update path
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(i)}
                    className="text-xs text-gray-400 hover:text-red-400 px-2 py-0.5 border border-gray-700 hover:border-red-600"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <div
                key={i}
                onDoubleClick={() => openLinkedPath(lp)}
                title="Double-click to open"
                className="flex items-center gap-1.5 bg-gray-900 border border-gray-600 px-2 py-1 cursor-default group"
              >
                <span className="text-gray-500 text-xs flex-shrink-0">
                  {lp.kind === 'folder' ? '📁' : '📄'}
                </span>
                <span className="text-xs font-mono text-gray-300 flex-1 min-w-0 truncate">
                  {truncateLeft(lp.path)}
                </span>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); openLinkedPath(lp) }}
                  title="Open"
                  className="text-gray-600 hover:text-blue-400 text-xs flex-shrink-0 px-0.5 opacity-0 group-hover:opacity-100 transition-none"
                >
                  ↗
                </button>
                <button
                  type="button"
                  onClick={() => remove(i)}
                  className="text-gray-600 hover:text-red-400 text-xs flex-shrink-0 leading-none px-0.5"
                >
                  ×
                </button>
              </div>
            ),
          )}
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={addFile}
          className="text-xs text-gray-400 hover:text-blue-400 px-2 py-1 border border-gray-600 hover:border-blue-600"
        >
          + Link file
        </button>
        <button
          type="button"
          onClick={addFolder}
          className="text-xs text-gray-400 hover:text-blue-400 px-2 py-1 border border-gray-600 hover:border-blue-600"
        >
          + Link folder
        </button>
      </div>
    </div>
  )
}
