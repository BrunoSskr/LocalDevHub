import React from 'react'
import { api } from '../../../utils/ipc'

interface Props {
  content: string
  onContentChange: (v: string) => void
  howToRun: string
  onHowToRunChange: (v: string) => void
}

export function FileRefFields({ content, onContentChange, howToRun, onHowToRunChange }: Props) {
  async function browse() {
    const path = await api.selectFile()
    if (path) onContentChange(path)
  }

  return (
    <>
      <div>
        <label className="block text-xs text-gray-400 mb-1">File path</label>
        <div className="flex gap-2">
          <input
            value={content}
            onChange={(e) => onContentChange(e.target.value)}
            className="flex-1 bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 font-mono focus:outline-none focus:border-blue-400"
            placeholder="/path/to/file"
          />
          <button
            type="button"
            onClick={browse}
            className="px-3 py-1.5 text-sm bg-gray-700 hover:bg-gray-600 text-gray-200 flex-shrink-0"
          >
            Browse
          </button>
        </div>
      </div>
      <div>
        <label className="block text-xs text-gray-400 mb-1">How to run <span className="text-gray-400">(optional)</span></label>
        <input
          value={howToRun}
          onChange={(e) => onHowToRunChange(e.target.value)}
          className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 font-mono focus:outline-none focus:border-blue-400"
          placeholder="e.g. python migrate.py"
        />
      </div>
    </>
  )
}
