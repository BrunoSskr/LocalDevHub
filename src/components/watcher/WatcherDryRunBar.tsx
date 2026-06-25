import React, { useEffect, useRef, useState } from 'react'
import type { WatchFolder, Project, ProjectWatchFolder, WatcherDryRunResult } from '../../types'
import { api } from '../../utils/ipc'
import { useTypeStore } from '../../store/typeStore'
import { ProjectChip } from '../projects/ProjectCard'

interface Props {
  folder: WatchFolder
  /** Only used to re-run the simulation when routing rules change — the simulation itself runs in the main process */
  assignments: ProjectWatchFolder[]
  projects: Project[]
  /** When provided, called with the result so the parent can annotate the pipeline */
  onResult?: (result: WatcherDryRunResult | null) => void
  compact?: boolean
}

export function WatcherDryRunBar({ folder, assignments, projects, onResult, compact }: Props) {
  const { types } = useTypeStore()
  const [filename, setFilename] = useState('')
  const [result, setResult] = useState<WatcherDryRunResult | null>(null)
  const debounceRef = useRef<number | null>(null)
  const filenameRef = useRef('')
  const prevFolderIdRef = useRef(folder.id)

  const typeIdToName = Object.fromEntries(types.map((t) => [t.id, t.name]))

  // Stable signature so identity churn of the assignments array doesn't re-trigger the effect
  const assignmentsSig = assignments
    .map((a) => `${a.id}:${a.enabled}:${a.defaultType}:${a.defaultTags.join(',')}:${JSON.stringify(a.extensionTypes)}`)
    .join('|')

  // Clear when switching watchers; re-run when the same watcher's config changes mid-typing
  useEffect(() => {
    if (prevFolderIdRef.current !== folder.id) {
      prevFolderIdRef.current = folder.id
      handleClear()
      return
    }
    if (filenameRef.current.trim()) runSimulation(filenameRef.current.trim())
  }, [folder, assignmentsSig])

  function runSimulation(name: string) {
    api.dryRunWatcherFile(folder.id, name).then((r) => {
      setResult(r)
      onResult?.(r)
    })
  }

  function handleChange(val: string) {
    setFilename(val)
    filenameRef.current = val
    if (debounceRef.current) window.clearTimeout(debounceRef.current)
    if (!val.trim()) {
      setResult(null)
      onResult?.(null)
      return
    }
    debounceRef.current = window.setTimeout(() => runSimulation(val.trim()), 150)
  }

  function handleClear() {
    if (debounceRef.current) window.clearTimeout(debounceRef.current)
    setFilename('')
    filenameRef.current = ''
    setResult(null)
    onResult?.(null)
  }

  return (
    <div style={{
      background: 'var(--clr-bg-surface)',
      border: '1px solid var(--clr-border)',
      borderRadius: 6,
      overflow: 'hidden',
    }}>
      {/* Input row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: compact ? '5px 8px' : '7px 10px' }}>
        <span style={{ fontSize: 10, color: 'var(--clr-text-micro)', flexShrink: 0, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.05em' }}>
          Dry run
        </span>
        <input
          value={filename}
          onChange={(e) => handleChange(e.target.value)}
          placeholder="Type a filename, e.g. report.pdf"
          style={{
            flex: 1, background: 'transparent', border: 'none', outline: 'none',
            fontSize: 11, color: 'var(--clr-text-secondary)',
            fontFamily: "'Consolas','Cascadia Code',monospace",
          }}
        />
        {filename && (
          <button
            onClick={handleClear}
            style={{ fontSize: 11, color: 'var(--clr-text-micro)', background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0 }}
          >
            ✕
          </button>
        )}
      </div>

      {/* Result */}
      {result && (
        <div style={{ borderTop: '1px solid var(--clr-border)', padding: compact ? '5px 8px' : '7px 10px' }}>
          {!result.passesFilter ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--clr-accent-warn)', fontWeight: 600 }}>✕ Filtered out</span>
              <span style={{ fontSize: 11, color: 'var(--clr-text-micro)' }}>{result.filterReason}</span>
            </div>
          ) : result.projects.length === 0 ? (
            <span style={{ fontSize: 11, color: 'var(--clr-text-micro)', fontStyle: 'italic' }}>
              Passes filter — no projects assigned, so nothing would happen
            </span>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, color: 'var(--clr-status-active)', fontWeight: 600 }}>✓ Passes filter</span>
                <span style={{ fontSize: 11, color: 'var(--clr-text-micro)' }}>→ added to {result.projects.length} project{result.projects.length !== 1 ? 's' : ''}</span>
              </div>
              {result.projects.map(({ projectId, tags, typeId }) => {
                const project = projects.find((p) => p.id === projectId)
                if (!project) return null
                const typeName = typeId ? (typeIdToName[typeId] ?? typeId) : null
                return (
                  <div key={projectId} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingLeft: 8 }}>
                    <ProjectChip name={project.name} color={project.color} onClick={(e) => e.preventDefault()} />
                    {typeName && (
                      <span style={{
                        fontSize: 11, padding: '1px 5px', borderRadius: 3,
                        background: 'var(--clr-bg-inset)', border: '1px solid var(--clr-border)',
                        color: 'var(--clr-text-secondary)',
                      }}>
                        {typeName}
                      </span>
                    )}
                    {tags.length > 0 && (
                      <span style={{ fontSize: 11, color: 'var(--clr-accent-info)' }}>
                        #{tags.join(' #')}
                      </span>
                    )}
                    {!typeName && tags.length === 0 && (
                      <span style={{ fontSize: 11, color: 'var(--clr-text-micro)', fontStyle: 'italic' }}>no type or tags</span>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
