import React, { useState, useMemo } from 'react'
import type { WatchFolder, Project } from '../../types'
import { api } from '../../utils/ipc'
import { ChipList } from '../common/ChipList'
import { TagInput } from '../common/TagInput'
import { TypeDropdown } from '../common/TypeDropdown'
import { useTypeStore } from '../../store/typeStore'
import { ProjectChip } from '../projects/ProjectCard'
import { NEUTRAL_COLOR } from '../../utils/colors'

// ── Wizard state ───────────────────────────────────────────────────────────

interface WizardState {
  // Source
  path: string
  label: string
  // Filter
  extensions: string[]
  blacklist: string[]
  depth: number
  // Classify
  extensionTypes: Record<string, string>
  defaultType: string
  // Projects
  assignments: Array<{
    projectId: string
    defaultTags: string[]
    extensionTypes: Record<string, string>
    defaultType: string
  }>
}

const DEFAULT_STATE: WizardState = {
  path: '',
  label: '',
  extensions: [],
  blacklist: [],
  depth: 10,
  extensionTypes: {},
  defaultType: '',
  assignments: [],
}

// ── Steps ──────────────────────────────────────────────────────────────────

const STEPS = ['Source', 'Filter', 'Projects', 'Review'] as const
type Step = typeof STEPS[number]

// ── Shared sub-styles ──────────────────────────────────────────────────────

const FL: React.CSSProperties = {
  fontSize: 10, fontWeight: 600, color: 'var(--clr-text-micro)',
  textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 4,
}
const FH: React.CSSProperties = { fontSize: 10, color: 'var(--clr-text-micro)', marginTop: 3 }
const INP: React.CSSProperties = {
  width: '100%', background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)',
  color: 'var(--clr-text-primary)', fontSize: 11, padding: '5px 9px', borderRadius: 4, outline: 'none',
}
const EXT_LBL: React.CSSProperties = {
  fontSize: 10, fontFamily: 'monospace', background: 'var(--clr-bg-inset)',
  color: 'var(--clr-text-secondary)', border: '1px solid var(--clr-border)',
  padding: '2px 7px', borderRadius: 3, display: 'inline-block',
}

// ── Step: Source ───────────────────────────────────────────────────────────

function StepSource({
  state,
  existingPaths,
  pathError,
  onState,
  onPathError,
}: {
  state: WizardState
  existingPaths: string[]
  pathError: string
  onState: (patch: Partial<WizardState>) => void
  onPathError: (e: string) => void
}) {
  async function handleBrowse() {
    const picked = await api.openFolderPicker()
    if (!picked) return
    onPathError('')
    const parts = picked.replace(/\\/g, '/').split('/')
    onState({ path: picked, label: state.label || parts[parts.length - 1] || picked })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={FL}>Folder path <span style={{ color: 'var(--clr-accent-danger)' }}>*</span></div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            value={state.path}
            onChange={(e) => { onState({ path: e.target.value }); onPathError('') }}
            placeholder="C:\Users\…"
            style={{ ...INP, flex: 1, fontFamily: 'monospace' }}
          />
          <button
            onClick={handleBrowse}
            className="px-3 py-1.5 text-xs bg-gray-700 hover:bg-gray-600 text-gray-200 flex-shrink-0"
            style={{ borderRadius: 'var(--border-radius-sm)' }}
          >
            Browse…
          </button>
        </div>
        {pathError && <div style={{ fontSize: 10, color: 'var(--clr-accent-danger)', marginTop: 3 }}>{pathError}</div>}
      </div>

      <div>
        <div style={FL}>Display label</div>
        <input
          value={state.label}
          onChange={(e) => onState({ label: e.target.value })}
          placeholder="Optional friendly name"
          style={INP}
        />
        <div style={FH}>Shown in the watcher list. Defaults to the folder name.</div>
      </div>
    </div>
  )
}

// ── Step: Filter ───────────────────────────────────────────────────────────

function StepFilter({ state, onState }: { state: WizardState; onState: (p: Partial<WizardState>) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={FL}>Watch for file extensions</div>
        <ChipList values={state.extensions} onChange={(v) => onState({ extensions: v })} placeholder=".pdf  .docx  · Enter to add" />
        <div style={FH}>Leave empty to pick up all file types.</div>
      </div>

      <div>
        <div style={FL}>Ignore patterns</div>
        <ChipList values={state.blacklist} onChange={(v) => onState({ blacklist: v })} placeholder="*.tmp  ~$*  · Enter to add" />
        <div style={FH}>Supports * ** and ?</div>
      </div>

      <div>
        <div style={FL}>Scan depth</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <input
            type="number"
            min={1}
            max={20}
            value={state.depth}
            onChange={(e) => onState({ depth: Math.min(20, Math.max(1, parseInt(e.target.value, 10) || 1)) })}
            style={{ ...INP, width: 64, textAlign: 'center' }}
          />
          <span style={{ fontSize: 10, color: 'var(--clr-text-micro)' }}>levels · 1 = top folder only, 20 = full recursion</span>
        </div>
      </div>
    </div>
  )
}

// ── Step: Projects ─────────────────────────────────────────────────────────

function StepProjects({
  state,
  projects,
  allTagNames,
  onState,
}: {
  state: WizardState
  projects: Project[]
  allTagNames: string[]
  onState: (p: Partial<WizardState>) => void
}) {
  const { types } = useTypeStore()
  const [addingProjectId, setAddingProjectId] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const unassigned = projects.filter((p) => !state.assignments.find((a) => a.projectId === p.id))

  function addProject() {
    if (!addingProjectId) return
    onState({ assignments: [...state.assignments, { projectId: addingProjectId, defaultTags: [], extensionTypes: {}, defaultType: '' }] })
    setExpandedId(addingProjectId)
    setAddingProjectId('')
  }

  function removeProject(projectId: string) {
    onState({ assignments: state.assignments.filter((a) => a.projectId !== projectId) })
    if (expandedId === projectId) setExpandedId(null)
  }

  function patchAssignment(projectId: string, patch: Partial<WizardState['assignments'][0]>) {
    onState({
      assignments: state.assignments.map((a) =>
        a.projectId === projectId ? { ...a, ...patch } : a
      ),
    })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {state.assignments.length === 0 && (
        <p style={{ fontSize: 12, color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>
          No projects assigned yet. Add one below (optional — you can do this later too).
        </p>
      )}

      {state.assignments.map((asgn) => {
        const project = projects.find((p) => p.id === asgn.projectId)
        const color = project?.color ?? NEUTRAL_COLOR
        const name = project?.name ?? asgn.projectId
        const isExpanded = expandedId === asgn.projectId
        const extRules = Object.entries(asgn.extensionTypes)

        return (
          <div key={asgn.projectId} style={{ background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)', borderRadius: 6 }}>
            {/* Header */}
            <div
              onClick={() => setExpandedId(isExpanded ? null : asgn.projectId)}
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: isExpanded ? '9px 12px 8px' : '9px 12px',
                borderBottom: isExpanded ? '1px solid var(--clr-border)' : undefined,
                background: isExpanded ? 'color-mix(in srgb, var(--clr-bg-elevated) 20%, transparent)' : undefined,
                borderRadius: isExpanded ? '6px 6px 0 0' : 6,
                cursor: 'pointer', userSelect: 'none',
              }}
            >
              <span style={{ width: 9, height: 9, borderRadius: '50%', flexShrink: 0, backgroundColor: color }} />
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--clr-text-primary)', flex: 1 }}>{name}</span>
              <span style={{ fontSize: 10, color: 'var(--clr-text-micro)' }}>{asgn.defaultTags.length} tags · {extRules.length} rules</span>
              <button
                onClick={(e) => { e.stopPropagation(); removeProject(asgn.projectId) }}
                style={{ fontSize: 10, color: 'var(--clr-text-micro)', background: 'none', border: 'none', cursor: 'pointer' }}
                onMouseEnter={(e) => e.currentTarget.style.color = 'var(--clr-accent-danger)'}
                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--clr-text-micro)'}
              >✕</button>
            </div>

            {/* Expanded body */}
            {isExpanded && (
              <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 9, fontWeight: 600, color: 'var(--clr-text-micro)', textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: 5 }}>Auto-tags</div>
                  <TagInput value={asgn.defaultTags} onChange={(tags) => patchAssignment(asgn.projectId, { defaultTags: tags })} allTags={allTagNames} placeholder="Add tags…" chipVariant="blue" />
                </div>

                <div>
                  <div style={{ fontSize: 9, fontWeight: 600, color: 'var(--clr-text-micro)', textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: 5 }}>Extension → Type overrides</div>
                  <div style={{ fontSize: 10, color: 'var(--clr-text-micro)', marginBottom: 6 }}>Leave empty to use watcher defaults.</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {extRules.map(([ext, typeId]) => (
                        <tr key={ext} style={{ borderBottom: '1px solid color-mix(in srgb, var(--clr-bg-elevated) 40%, transparent)' }}>
                          <td style={{ padding: '3px 0' }}><span style={EXT_LBL}>{ext}</span></td>
                          <td style={{ padding: '3px 8px', color: 'var(--clr-border-faint)', fontSize: 11 }}>→</td>
                          <td style={{ padding: '3px 0' }}>
                            <TypeDropdown value={typeId} types={types} onChange={(id) => patchAssignment(asgn.projectId, { extensionTypes: { ...asgn.extensionTypes, [ext]: id } })} />
                          </td>
                          <td style={{ width: 22 }}>
                            <button onClick={() => { const u = { ...asgn.extensionTypes }; delete u[ext]; patchAssignment(asgn.projectId, { extensionTypes: u }) }} style={{ fontSize: 10, color: 'var(--clr-border)', background: 'none', border: 'none', cursor: 'pointer' }}>✕</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <div style={{ fontSize: 9, fontWeight: 600, color: 'var(--clr-text-micro)', textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: 5 }}>Fallback type</div>
                  <TypeDropdown
                    value={asgn.defaultType}
                    types={types}
                    onChange={(id) => patchAssignment(asgn.projectId, { defaultType: id })}
                    allowNone
                    noneLabel="Use watcher default"
                    placeholder="Use watcher default"
                  />
                </div>
              </div>
            )}
          </div>
        )
      })}

      {/* Add project */}
      {unassigned.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <select
            value={addingProjectId}
            onChange={(e) => setAddingProjectId(e.target.value)}
            style={{ flex: 1, background: 'var(--clr-bg-base)', border: '1px solid var(--clr-border)', color: 'var(--clr-text-micro)', fontSize: 11, padding: '5px 9px', borderRadius: 4, outline: 'none', cursor: 'pointer' }}
          >
            <option value="">+ Assign a project to this watcher…</option>
            {unassigned.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {addingProjectId && (
            <button
              onClick={addProject}
              style={{ fontSize: 11, color: 'var(--clr-accent-info)', background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0 }}
            >Add</button>
          )}
        </div>
      )}
    </div>
  )
}

// ── Step: Review ───────────────────────────────────────────────────────────

function StepReview({
  state,
  projects,
  typeIdToName,
}: {
  state: WizardState
  projects: Project[]
  typeIdToName: Record<string, string>
}) {
  const extEntries = Object.entries(state.extensionTypes)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)', borderRadius: 6, padding: '10px 12px' }}>
        <div style={{ ...FL, marginBottom: 6 }}>Source</div>
        <div style={{ fontSize: 12, color: 'var(--clr-text-primary)', fontWeight: 600, marginBottom: 2 }}>{state.label || state.path.replace(/\\/g, '/').split('/').pop() || state.path}</div>
        <div style={{ fontSize: 10, color: 'var(--clr-text-micro)', fontFamily: 'monospace' }}>{state.path}</div>
      </div>

      <div style={{ background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)', borderRadius: 6, padding: '10px 12px' }}>
        <div style={{ ...FL, marginBottom: 6 }}>Filter</div>
        <div style={{ fontSize: 11, color: 'var(--clr-text-secondary)' }}>
          Extensions: {state.extensions.length > 0 ? state.extensions.join(', ') : 'all types'}
          {' · '}Depth: {state.depth}
          {state.blacklist.length > 0 && ` · ${state.blacklist.length} ignore pattern${state.blacklist.length !== 1 ? 's' : ''}`}
        </div>
      </div>

      {(extEntries.length > 0 || state.defaultType) && (
        <div style={{ background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)', borderRadius: 6, padding: '10px 12px' }}>
          <div style={{ ...FL, marginBottom: 6 }}>Classify defaults</div>
          {extEntries.map(([ext, typeId]) => (
            <div key={ext} style={{ fontSize: 11, color: 'var(--clr-text-secondary)', marginBottom: 2 }}>
              <span style={{ fontFamily: 'monospace', color: 'var(--clr-text-primary)' }}>{ext}</span>
              {' → '}
              {typeIdToName[typeId] ?? typeId}
            </div>
          ))}
          {state.defaultType && (
            <div style={{ fontSize: 11, color: 'var(--clr-text-secondary)' }}>Fallback: {typeIdToName[state.defaultType] ?? state.defaultType}</div>
          )}
        </div>
      )}

      <div style={{ background: 'var(--clr-bg-surface)', border: '1px solid var(--clr-border)', borderRadius: 6, padding: '10px 12px' }}>
        <div style={{ ...FL, marginBottom: 6 }}>Projects ({state.assignments.length})</div>
        {state.assignments.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--clr-text-micro)', fontStyle: 'italic' }}>None assigned yet — you can add them after creating the watcher.</div>
        ) : (
          state.assignments.map((asgn) => {
            const project = projects.find((p) => p.id === asgn.projectId)
            return (
              <div key={asgn.projectId} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                {project && <ProjectChip name={project.name} color={project.color} onClick={(e) => e.preventDefault()} />}
                {asgn.defaultTags.length > 0 && (
                  <span style={{ fontSize: 11, color: 'var(--clr-accent-info)' }}>#{asgn.defaultTags.join(' #')}</span>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

// ── Compact flow summary (pinned right side) ───────────────────────────────

function CompactFlowSummary({ state, currentStep }: { state: WizardState; currentStep: number }) {
  const stages = [
    { label: 'SOURCE', done: currentStep > 0, text: state.path ? (state.path.replace(/\\/g, '/').split('/').pop() || state.path) : 'Not set' },
    { label: 'FILTER', done: currentStep > 1, text: state.extensions.length > 0 ? state.extensions.join(', ') : 'All types' },
    { label: 'PROJECTS', done: currentStep > 2, text: state.assignments.length > 0 ? `${state.assignments.length} assigned` : 'None yet' },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      {stages.map((s, i) => (
        <React.Fragment key={s.label}>
          <div style={{
            display: 'flex', alignItems: 'flex-start', gap: 8,
            padding: '6px 10px',
            background: i === currentStep - 1 ? 'color-mix(in srgb, var(--clr-accent-info) 8%, transparent)' : 'transparent',
            borderRadius: 4,
          }}>
            <span style={{
              fontSize: 9, fontWeight: 700, color: s.done ? 'var(--clr-status-active)' : 'var(--clr-text-micro)',
              textTransform: 'uppercase', letterSpacing: '.08em', flexShrink: 0, marginTop: 2,
            }}>
              {s.done ? '✓' : '·'} {s.label}
            </span>
            <span style={{ fontSize: 10, color: 'var(--clr-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {s.text}
            </span>
          </div>
          {i < stages.length - 1 && (
            <div style={{ width: 1, height: 8, background: 'var(--clr-border)', marginLeft: 14 }} />
          )}
        </React.Fragment>
      ))}
    </div>
  )
}

// ── Main stepper ───────────────────────────────────────────────────────────

interface Props {
  projects: Project[]
  existingPaths: string[]
  allTagNames: string[]
  onCancel: () => void
  onCreated: (folder: WatchFolder) => void
}

export function WatcherCreateStepper({ projects, existingPaths, allTagNames, onCancel, onCreated }: Props) {
  const { types } = useTypeStore()
  const [stepIdx, setStepIdx] = useState(0)
  const [state, setState] = useState<WizardState>(DEFAULT_STATE)
  const [pathError, setPathError] = useState('')
  const [saving, setSaving] = useState(false)

  const typeIdToName = useMemo(() => Object.fromEntries(types.map((t) => [t.id, t.name])), [types])

  function patch(p: Partial<WizardState>) {
    setState((prev) => ({ ...prev, ...p }))
  }

  function validate(): boolean {
    if (!state.path.trim()) { setPathError('Path is required'); return false }
    const norm = state.path.replace(/\\/g, '/').toLowerCase()
    if (existingPaths.some((p) => p.replace(/\\/g, '/').toLowerCase() === norm)) {
      setPathError('This folder is already being watched')
      return false
    }
    setPathError('')
    return true
  }

  function handleNext() {
    if (stepIdx === 0 && !validate()) return
    setStepIdx((i) => Math.min(i + 1, STEPS.length - 1))
  }

  function handleBack() {
    setStepIdx((i) => Math.max(i - 1, 0))
  }

  async function handleCreate() {
    if (!validate()) { setStepIdx(0); return }
    setSaving(true)
    try {
      const folder = await api.createWatchFolder({
        path: state.path.trim(),
        label: state.label.trim(),
        extensions: state.extensions,
        blacklist: state.blacklist,
        depth: state.depth,
      })

      // Apply watcher-level classify defaults
      if (Object.keys(state.extensionTypes).length > 0 || state.defaultType) {
        await api.updateWatchFolder(folder.id, {
          extensionTypes: state.extensionTypes,
          defaultType: state.defaultType || null,
        })
      }

      // Create project assignments
      for (const asgn of state.assignments) {
        const created = await api.assignFolderToProject(folder.id, asgn.projectId, asgn.defaultTags)
        if (asgn.defaultType || Object.keys(asgn.extensionTypes).length > 0) {
          await api.updateFolderAssignment(created.id, {
            extensionTypes: asgn.extensionTypes,
            defaultType: asgn.defaultType || null,
          })
        }
      }

      onCreated(folder)
    } finally {
      setSaving(false)
    }
  }

  const isLastStep = stepIdx === STEPS.length - 1

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
      {/* ── Left: stepper + form ── */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* Stepper header */}
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 20px', borderBottom: '1px solid var(--clr-border)', flexShrink: 0, gap: 0 }}>
          {STEPS.map((step, i) => (
            <React.Fragment key={step}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: i < stepIdx ? 'pointer' : 'default' }} onClick={() => { if (i < stepIdx) setStepIdx(i) }}>
                <span style={{
                  width: 22, height: 22, borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 10, fontWeight: 700, flexShrink: 0,
                  background: i < stepIdx
                    ? 'color-mix(in srgb, var(--clr-status-active) 22%, transparent)'
                    : i === stepIdx
                      ? 'color-mix(in srgb, var(--clr-accent-info) 22%, transparent)'
                      : 'var(--clr-bg-inset)',
                  color: i <= stepIdx ? 'var(--clr-text-primary)' : 'var(--clr-text-micro)',
                  border: i === stepIdx ? '2px solid var(--clr-accent-info)' : '2px solid transparent',
                }}>
                  {i < stepIdx ? '✓' : i + 1}
                </span>
                <span style={{
                  fontSize: 11, fontWeight: i === stepIdx ? 600 : 400,
                  color: i === stepIdx ? 'var(--clr-text-primary)' : i < stepIdx ? 'var(--clr-status-active)' : 'var(--clr-text-micro)',
                }}>
                  {step}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <div style={{ flex: 1, height: 1, background: i < stepIdx ? 'var(--clr-status-active)' : 'var(--clr-border)', margin: '0 8px' }} />
              )}
            </React.Fragment>
          ))}
        </div>

        {/* Form body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
          {stepIdx === 0 && <StepSource state={state} existingPaths={existingPaths} pathError={pathError} onState={patch} onPathError={setPathError} />}
          {stepIdx === 1 && <StepFilter state={state} onState={patch} />}
          {stepIdx === 2 && <StepProjects state={state} projects={projects} allTagNames={allTagNames} onState={patch} />}
          {stepIdx === 3 && <StepReview state={state} projects={projects} typeIdToName={typeIdToName} />}
        </div>

        {/* Navigation */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '12px 24px', borderTop: '1px solid var(--clr-border)', flexShrink: 0,
        }}>
          <button onClick={onCancel} className="btn-ghost px-4 py-1.5 text-sm">Cancel</button>
          <div style={{ display: 'flex', gap: 8 }}>
            {stepIdx > 0 && (
              <button onClick={handleBack} className="btn-ghost px-4 py-1.5 text-sm">← Back</button>
            )}
            {!isLastStep ? (
              <button onClick={handleNext} className="btn-primary px-4 py-1.5 text-sm">
                Next →
              </button>
            ) : (
              <button onClick={handleCreate} disabled={saving} className="btn-primary px-4 py-1.5 text-sm">
                {saving ? 'Creating…' : '✓ Create watcher'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── Right: compact summary + dry-run ── */}
      <div style={{
        width: 220, flexShrink: 0,
        borderLeft: '1px solid var(--clr-border)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
        background: 'var(--clr-bg-inset)',
      }}>
        <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--clr-border)', flexShrink: 0 }}>
          <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--clr-text-micro)', textTransform: 'uppercase', letterSpacing: '.07em' }}>
            Flow preview
          </span>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '10px 8px' }}>
          <CompactFlowSummary state={state} currentStep={stepIdx} />
        </div>
      </div>
    </div>
  )
}
