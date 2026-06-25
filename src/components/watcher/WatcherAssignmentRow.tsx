import React, { useEffect, useState } from 'react'
import type { ProjectWatchFolder, Project } from '../../types'
import { TagInput } from '../common/TagInput'
import { TypeDropdown } from '../common/TypeDropdown'
import { api } from '../../utils/ipc'
import { ChevronIcon } from '../common/Icon'
import { ToggleSwitch } from '../common/ToggleSwitch'
import { useTypeStore } from '../../store/typeStore'
import { NEUTRAL_COLOR } from '../../utils/colors'

interface Props {
  assignment: ProjectWatchFolder
  project: Project | undefined
  allTagNames: string[]
  onRemove: () => void
  onUpdate: (updated: ProjectWatchFolder) => void
  forceExpanded?: boolean
}

// Shared label style from mockup: 9px uppercase bold gray-500 + inline hint
const LBL: React.CSSProperties = {
  fontSize: 9, fontWeight: 600, color: 'var(--clr-text-micro)',
  textTransform: 'uppercase', letterSpacing: '.07em',
}
const HINT: React.CSSProperties = {
  fontSize: 9, fontWeight: 400, color: 'var(--clr-text-micro)',
  textTransform: 'none', letterSpacing: 0,
}
const EXT_LBL: React.CSSProperties = {
  fontSize: 10, fontFamily: 'monospace',
  background: 'var(--clr-bg-inset)', color: 'var(--clr-text-secondary)',
  border: '1px solid var(--clr-border)', padding: '2px 7px', borderRadius: 3,
  display: 'inline-block', whiteSpace: 'nowrap',
}

export function WatcherAssignmentRow({ assignment, project, allTagNames, onRemove, onUpdate, forceExpanded }: Props) {
  const { types } = useTypeStore()
  const [expanded, setExpanded] = useState(forceExpanded ?? false)
  const [tags, setTags] = useState(assignment.defaultTags)
  const [defaultType, setDefaultType] = useState(assignment.defaultType ?? '')
  const [extensionTypes, setExtensionTypes] = useState(assignment.extensionTypes)
  const [enabled, setEnabled] = useState(assignment.enabled)
  const [newExt, setNewExt] = useState('')
  const [newExtType, setNewExtType] = useState('')

  useEffect(() => {
    setTags(assignment.defaultTags)
    setDefaultType(assignment.defaultType ?? '')
    setExtensionTypes(assignment.extensionTypes)
    setEnabled(assignment.enabled)
  }, [assignment.id])

  const projectColor = project?.color ?? NEUTRAL_COLOR
  const projectName = project?.name ?? assignment.projectId
  const extRules = Object.entries(extensionTypes)
  const tagCount = tags.length
  const ruleCount = extRules.length

  async function handleTagsChange(newTags: string[]) {
    setTags(newTags)
    await api.updateFolderAssignment(assignment.id, { defaultTags: newTags })
    onUpdate({ ...assignment, defaultTags: newTags, defaultType: defaultType || null, extensionTypes })
  }

  async function handleDefaultTypeChange(typeId: string) {
    setDefaultType(typeId)
    const val = typeId || null
    await api.updateFolderAssignment(assignment.id, { defaultType: val })
    onUpdate({ ...assignment, defaultTags: tags, defaultType: val, extensionTypes })
  }

  async function applyExtensionTypes(updated: Record<string, string>) {
    setExtensionTypes(updated)
    await api.updateFolderAssignment(assignment.id, { extensionTypes: updated })
    onUpdate({ ...assignment, defaultTags: tags, defaultType: defaultType || null, extensionTypes: updated })
  }

  async function handleAddExtRule() {
    if (!newExt.trim() || !newExtType) return
    const ext = newExt.trim().startsWith('.') ? newExt.trim().toLowerCase() : '.' + newExt.trim().toLowerCase()
    if (extensionTypes[ext]) return
    await applyExtensionTypes({ ...extensionTypes, [ext]: newExtType })
    setNewExt('')
    setNewExtType('')
  }

  async function handleRemoveExtRule(ext: string) {
    const updated = { ...extensionTypes }
    delete updated[ext]
    await applyExtensionTypes(updated)
  }

  async function handleEnabledChange(val: boolean) {
    setEnabled(val)
    await api.updateFolderAssignment(assignment.id, { enabled: val })
    onUpdate({ ...assignment, defaultTags: tags, defaultType: defaultType || null, extensionTypes, enabled: val })
  }

  // Derive glow color from project color for expanded header dot
  const dotGlow = expanded ? `0 0 4px ${projectColor}66` : undefined

  return (
    <div style={{
      background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)',
      borderRadius: 6, marginBottom: 10,
    }}>
      {/* ── Card header ── */}
      <div
        onClick={() => { if (!forceExpanded) setExpanded((v) => !v) }}
        style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: expanded ? '9px 12px 8px' : '9px 12px',
          borderBottom: expanded ? '1px solid var(--clr-border)' : undefined,
          background: expanded ? 'color-mix(in srgb, var(--clr-bg-elevated) 20%, transparent)' : undefined,
          borderRadius: expanded ? '6px 6px 0 0' : 6,
          cursor: forceExpanded ? 'default' : 'pointer', userSelect: 'none',
        }}
      >
        {/* Project dot */}
        <span style={{
          width: 9, height: 9, borderRadius: '50%', flexShrink: 0,
          backgroundColor: projectColor,
          boxShadow: dotGlow,
        }} />
        {/* Project name */}
        <span style={{
          fontSize: 12, fontWeight: 600,
          color: enabled ? 'var(--clr-text-primary)' : 'var(--clr-text-dim)',
          flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {projectName}
          {!enabled && <span style={{ fontSize: 10, fontWeight: 400, color: 'var(--clr-text-micro)', marginLeft: 6 }}>off</span>}
        </span>
        {/* Enabled switch */}
        <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', flexShrink: 0 }}>
          <ToggleSwitch checked={enabled} onChange={handleEnabledChange} label={`${projectName} assignment enabled`} />
        </span>
        {/* Collapsed summary chips */}
        {!expanded && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <span style={{
              background: 'var(--clr-bg-inset)', border: '1px solid var(--clr-border)',
              padding: '1px 6px', borderRadius: 3, fontSize: 11, color: 'var(--clr-text-micro)',
            }}>
              {tagCount} {tagCount === 1 ? 'tag' : 'tags'}
            </span>
            <span style={{
              background: 'var(--clr-bg-inset)', border: '1px solid var(--clr-border)',
              padding: '1px 6px', borderRadius: 3, fontSize: 11, color: 'var(--clr-text-micro)',
            }}>
              {ruleCount} {ruleCount === 1 ? 'rule' : 'rules'}
            </span>
          </div>
        )}
        {/* Chevron */}
        <ChevronIcon size={10} direction={expanded ? 'down' : 'right'} color={expanded ? 'var(--clr-accent-info)' : 'var(--clr-border-faint)'} style={{ marginLeft: 'auto' }} />
        {/* Remove */}
        <RemoveBtn onClick={(e) => { e.stopPropagation(); onRemove() }} />
      </div>

      {/* ── Expanded body ── */}
      {expanded && (
        <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>

          {/* Auto-tags */}
          <div>
            <div style={{ ...LBL, marginBottom: 5 }}>
              Auto-tags{' '}
              <span style={HINT}>applied to every file from this watcher</span>
            </div>
            <TagInput
              value={tags}
              onChange={handleTagsChange}
              allTags={allTagNames}
              placeholder="Add tags…"
              chipVariant="blue"
            />
          </div>

          {/* Extension → Type rules */}
          <div>
            <div style={{ ...LBL, marginBottom: 5 }}>
              Extension → Type{' '}
              <span style={HINT}>determines resource type on detection</span>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <tbody>
                {extRules.map(([ext, typeId]) => (
                  <tr key={ext} style={{ borderBottom: '1px solid color-mix(in srgb, var(--clr-bg-elevated) 40%, transparent)' }}>
                    <td style={{ padding: '4px 0', verticalAlign: 'middle' }}>
                      <span style={EXT_LBL}>{ext}</span>
                    </td>
                    <td style={{ padding: '4px 8px', width: 20, textAlign: 'center', color: 'var(--clr-border-faint)', fontSize: 11, verticalAlign: 'middle' }}>
                      →
                    </td>
                    <td style={{ padding: '4px 0', verticalAlign: 'middle' }}>
                      <TypeDropdown
                        value={typeId}
                        types={types}
                        onChange={(id) => applyExtensionTypes({ ...extensionTypes, [ext]: id })}
                      />
                    </td>
                    <td style={{ width: 22, textAlign: 'right', verticalAlign: 'middle' }}>
                      <ExtRemoveBtn onClick={() => handleRemoveExtRule(ext)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Add-rule row */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 6,
              marginTop: 6, paddingTop: 6,
              borderTop: '1px solid color-mix(in srgb, var(--clr-bg-elevated) 30%, transparent)',
            }}>
              <input
                value={newExt}
                onChange={(e) => setNewExt(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleAddExtRule() }}
                placeholder=".ext"
                style={{
                  width: 60, background: 'var(--clr-bg-base)', border: '1px solid var(--clr-border)',
                  color: 'var(--clr-text-secondary)', fontSize: 10, fontFamily: 'monospace',
                  padding: '3px 7px', borderRadius: 3, outline: 'none', textAlign: 'center',
                  flexShrink: 0,
                }}
              />
              <span style={{ color: 'var(--clr-border-faint)', fontSize: 10, flexShrink: 0 }}>→</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <TypeDropdown
                  value={newExtType}
                  types={types}
                  onChange={(id) => setNewExtType(id)}
                  placeholder="— select type —"
                />
              </div>
              {newExt.trim() && newExtType ? (
                <button
                  type="button"
                  onClick={handleAddExtRule}
                  style={{ fontSize: 10, color: 'var(--clr-accent-info)', background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0 }}
                >
                  + Add
                </button>
              ) : null}
            </div>
          </div>

          {/* Fallback type */}
          <div>
            <div style={{ ...LBL, marginBottom: 5 }}>
              Fallback type{' '}
              <span style={HINT}>when no extension rule matches</span>
            </div>
            <TypeDropdown
              value={defaultType}
              types={types}
              onChange={handleDefaultTypeChange}
              allowNone
              noneLabel="None (unassigned)"
              placeholder="None (unassigned)"
            />
          </div>

        </div>
      )}
    </div>
  )
}

// Small helpers kept out of the main render to avoid inline arrow-fn churn
function RemoveBtn({ onClick }: { onClick: (e: React.MouseEvent) => void }) {
  const [hovered, setHovered] = useState(false)
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        fontSize: 10, color: hovered ? 'var(--clr-accent-danger)' : 'var(--clr-text-micro)',
        background: 'none', border: 'none', cursor: 'pointer', marginLeft: 4, flexShrink: 0,
      }}
    >
      ✕
    </button>
  )
}

function ExtRemoveBtn({ onClick }: { onClick: () => void }) {
  const [hovered, setHovered] = useState(false)
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        fontSize: 10, color: hovered ? 'var(--clr-accent-danger)' : 'var(--clr-border)',
        background: 'none', border: 'none', cursor: 'pointer',
      }}
    >
      ✕
    </button>
  )
}
