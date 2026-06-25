import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Sortable from 'sortablejs'
import { Group, Panel, Separator } from 'react-resizable-panels'
import type { Layout } from 'react-resizable-panels'
import { useTypeStore } from '../store/typeStore'
import { useResourceStore } from '../store/resourceStore'
import { useUIStore } from '../store/uiStore'
import { ColorPicker } from '../components/common/ColorPicker'
import { PageBanner } from '../components/common/PageBanner'
import { LayersIcon, ChevronIcon, InfoIcon } from '../components/common/Icon'
import { ProjectSearchBar, type ProjectSearchBarHandle } from '../components/search/ProjectSearchBar'
import { TagInput } from '../components/common/TagInput'
import { useContextMenu } from '../components/common/ContextMenu'
import { api } from '../utils/ipc'
import { TypeBadge } from '../components/common/TypeBadge'
import { useTypeResources, type TypeFilter } from '../hooks/useTypeResources'
import { usePreservedState, usePreservedScroll, useEffectOnDepChange } from '../hooks/usePreservedPageState'
import type { SearchChip } from '../store/uiStore'
import { TypeUsedInPane } from '../components/types/TypeUsedInPane'
import { TypeResourcesPane } from '../components/types/TypeResourcesPane'
import type { ResourceTypeDefinition, TypeField } from '../types'
import { DEFAULT_TYPE_COLOR } from '../types/colors'

const PANEL_LAYOUT_KEY = 'devhub:3pane-layout'
function loadTypePanelLayout(): Layout | undefined {
  try {
    const raw = localStorage.getItem(PANEL_LAYOUT_KEY)
    return raw ? (JSON.parse(raw) as Layout) : undefined
  } catch {
    return undefined
  }
}

const FIELD_TYPES: Array<{ value: TypeField['type']; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'textarea', label: 'Textarea' },
  { value: 'path', label: 'Path' },
  { value: 'url', label: 'URL' },
  { value: 'linked_files', label: 'Linked files / folders' },
  { value: 'linked_resources', label: 'Linked resources' },
]

function randomId() {
  return Math.random().toString(36).slice(2)
}

// ── TypeEditor modal ──────────────────────────────────────────────────────────

interface TypeEditorProps {
  typeToEdit: ResourceTypeDefinition | null
  projectId?: string | null
  onClose: () => void
  onSaved: () => void
}

export function TypeEditor({ typeToEdit, projectId, onClose, onSaved }: TypeEditorProps) {
  const { createType, updateType } = useTypeStore()
  const { pushModal, popModal, isTopModal } = useUIStore()
  const MODAL_ID = 'type-editor'
  const isNew = typeToEdit === null
  const poppedRef = useRef(false)

  const [name, setName] = useState(typeToEdit?.name ?? '')
  const [abbreviation, setAbbreviation] = useState(typeToEdit?.abbreviation ?? '')
  const [color, setColor] = useState(typeToEdit?.color ?? DEFAULT_TYPE_COLOR)
  const [description, setDescription] = useState(typeToEdit?.description ?? '')
  const [fields, setFields] = useState<TypeField[]>(typeToEdit?.fields ?? [])
  // Default copy field is 'name' for new types; preserve existing setting otherwise
  const [copyFieldKey, setCopyFieldKey] = useState<string | null>(
    isNew ? 'name' : (typeToEdit?.copyFieldKey ?? 'name')
  )
  const [openFieldKey, setOpenFieldKey] = useState<string | null>(
    isNew ? null : (typeToEdit?.openFieldKey ?? null)
  )
  const [autoTags, setAutoTags] = useState<string[]>(typeToEdit?.autoTags ?? [])
  const [localAutoTags, setLocalAutoTags] = useState<string[]>([])
  const [nameError, setNameError] = useState('')
  const [abbrError, setAbbrError] = useState('')
  const [saving, setSaving] = useState(false)

  // Pending add-field state
  const [showAddField, setShowAddField] = useState(false)
  const [pendingFieldName, setPendingFieldName] = useState('')
  const [pendingFieldType, setPendingFieldType] = useState<TypeField['type']>('text')
  const [pendingFieldRequired, setPendingFieldRequired] = useState(false)
  const [pendingFieldError, setPendingFieldError] = useState('')

  useEffect(() => {
    poppedRef.current = false  // reset on each invocation so StrictMode double-mount doesn't stick
    pushModal(MODAL_ID)
    return () => {
      if (!poppedRef.current) {
        poppedRef.current = true
        popModal()
      }
    }
  }, [])

  useEffect(() => {
    if (!projectId || !typeToEdit?.id) return
    api.getProjectTypeAutoTags(projectId, typeToEdit.id).then(setLocalAutoTags)
  }, [projectId, typeToEdit?.id])

  function handleClose() {
    if (!poppedRef.current) {
      poppedRef.current = true
      popModal()
    }
    onClose()
  }

  function handleBackdropClick() {
    if (isTopModal(MODAL_ID)) handleClose()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    let ok = true
    if (!name.trim()) { setNameError('Name is required'); ok = false }
    const abbrTrimmed = abbreviation.trim().toUpperCase()
    if (!abbrTrimmed) { setAbbrError('Abbreviation is required'); ok = false }
    if (abbrTrimmed.length > 4) { setAbbrError('Max 4 characters'); ok = false }
    if (!ok) return

    // Auto-confirm a pending field if name is filled
    let finalFields = fields
    if (showAddField && pendingFieldName.trim()) {
      const key = pendingFieldName.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')
      finalFields = [
        ...fields,
        {
          id: randomId(),
          name: pendingFieldName.trim(),
          key,
          type: pendingFieldType,
          required: pendingFieldRequired,
          deletable: true,
        },
      ]
      setFields(finalFields)
      setShowAddField(false)
      setPendingFieldName('')
      setPendingFieldRequired(false)
    }

    setSaving(true)
    try {
      if (isNew) {
        await createType({ name: name.trim(), abbreviation: abbrTrimmed, color, description, fields: finalFields, copyFieldKey, openFieldKey, autoTags })
      } else {
        await updateType(typeToEdit!.id, { name: name.trim(), abbreviation: abbrTrimmed, color, description, fields: finalFields, copyFieldKey, openFieldKey, autoTags })
        if (projectId) {
          await api.setProjectTypeAutoTags(projectId, typeToEdit!.id, localAutoTags)
        }
      }
      onSaved()
    } finally {
      setSaving(false)
    }
  }

  function moveField(idx: number, dir: -1 | 1) {
    setFields((prev) => {
      const next = [...prev]
      const swap = idx + dir
      if (swap < 0 || swap >= next.length) return prev
      ;[next[idx], next[swap]] = [next[swap], next[idx]]
      return next
    })
  }

  function removeField(id: string) {
    setFields((prev) => {
      const removed = prev.find((f) => f.id === id)
      if (removed) {
        if (openFieldKey === removed.key) setOpenFieldKey(null)
        if (copyFieldKey === removed.key) setCopyFieldKey('name')
      }
      return prev.filter((f) => f.id !== id)
    })
  }

  function handleAddFieldConfirm() {
    if (!pendingFieldName.trim()) { setPendingFieldError('Field name is required'); return }
    const key = pendingFieldName.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '')
    setFields((prev) => [
      ...prev,
      { id: randomId(), name: pendingFieldName.trim(), key, type: pendingFieldType, required: pendingFieldRequired, deletable: true },
    ])
    setShowAddField(false)
    setPendingFieldName('')
    setPendingFieldType('text')
    setPendingFieldRequired(false)
    setPendingFieldError('')
  }

  function handleAddFieldCancel() {
    setShowAddField(false)
    setPendingFieldName('')
    setPendingFieldType('text')
    setPendingFieldRequired(false)
    setPendingFieldError('')
  }

  const showFields = typeToEdit?.id !== 'unassigned'

  return (
    <>
      <div
        className="fixed inset-0 bg-black/60 flex items-center justify-center z-50"
        onClick={handleBackdropClick}
      >
        <div
          className="bg-gray-800 border border-gray-700 w-[520px] max-h-[90vh] flex flex-col overflow-hidden"
          style={{ borderRadius: 'var(--border-radius-lg)' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-700 flex-shrink-0">
            <h2 className="text-sm font-semibold text-gray-100">
              {isNew ? 'New type' : `Edit type — ${typeToEdit!.name}`}
            </h2>
            <button onClick={handleClose} className="text-gray-400 hover:text-gray-100 text-xl leading-none">
              ×
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-5 overflow-y-auto [scrollbar-gutter:stable]">
            <div className="flex gap-3">
              <div className="w-24">
                <label className="block text-xs text-gray-400 mb-1">Abbreviation</label>
                <input
                  autoFocus
                  value={abbreviation}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
                    setAbbreviation(val)
                    setAbbrError('')
                  }}
                  maxLength={4}
                  className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400 font-mono uppercase text-center"
                  placeholder="ABCD"
                />
                {abbrError && <p className="text-xs text-red-400 mt-1">{abbrError}</p>}
              </div>
              <div className="flex-1">
                <label className="block text-xs text-gray-400 mb-1">Name</label>
                <input
                  value={name}
                  onChange={(e) => { setName(e.target.value); setNameError('') }}
                  className="w-full bg-gray-900 border border-gray-600 text-gray-100 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-400"
                  placeholder="Type name"
                />
                {nameError && <p className="text-xs text-red-400 mt-1">{nameError}</p>}
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">Color</label>
              <ColorPicker value={color} onChange={setColor} />
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">
                Description <span className="text-gray-400">(optional)</span>
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400 resize-none"
                placeholder="Short description of this type"
              />
            </div>

            {showFields && (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs text-gray-400 font-medium uppercase tracking-wide">Fields</span>
                </div>
                <div className="border border-gray-700" style={{ borderRadius: 'var(--card-radius)', overflow: 'hidden' }}>
                  {/* Column headers */}
                  <div className="flex items-center gap-2 px-3 py-1 border-b border-gray-700/60 bg-gray-900/40">
                    <span className="flex-1 min-w-0 text-micro text-gray-500 uppercase tracking-wide">Field</span>
                    <span className="text-micro text-gray-500 uppercase tracking-wide w-24 cursor-help" title="Field type is fixed after creation to protect existing data">Type</span>
                    <span className="text-micro text-gray-500 uppercase tracking-wide w-10 text-center">Req</span>
                    <span className="text-micro text-gray-500 uppercase tracking-wide w-14 text-center cursor-help" title="Which field value is copied to clipboard on Ctrl+C">Copy</span>
                    <span className="text-micro text-gray-500 uppercase tracking-wide w-14 text-center cursor-help" title="Which field is opened on double-click (path and URL fields only)">Open</span>
                    <span className="w-14" />
                  </div>

                  {/* Built-in Name row */}
                  <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-700/60">
                    <span className="flex-1 min-w-0 truncate text-sm text-gray-200">Name</span>
                    <span className="text-xs text-gray-500 w-24 truncate">text</span>
                    <span className="w-10 text-center text-xs text-blue-400" title="Required">✓</span>
                    <div className="w-14 flex justify-center">
                      <input
                        type="radio"
                        name="copyFieldKey"
                        checked={copyFieldKey === 'name'}
                        onChange={() => setCopyFieldKey('name')}
                        onClick={() => { if (copyFieldKey === 'name') setCopyFieldKey(null) }}
                        className="accent-blue-500 cursor-pointer"
                        title="Copy name with Ctrl+C"
                      />
                    </div>
                    <span className="w-14" />
                    <span className="text-gray-600 text-xs w-14">🔒</span>
                  </div>

                  {/* Custom fields */}
                  {fields.map((f, idx) => (
                    <div
                      key={f.id}
                      className="flex items-center gap-2 px-3 py-2 border-b border-gray-700/60 last:border-b-0"
                    >
                      <span className="flex-1 min-w-0 truncate text-sm text-gray-200" title={f.name}>{f.name}</span>
                      <span className="text-xs text-gray-500 w-24 truncate">{f.type}</span>
                      <span className="w-10 text-center text-xs" title={f.required ? 'Required' : 'Optional'}>
                        {f.required ? <span className="text-blue-400">✓</span> : <span className="text-gray-600">–</span>}
                      </span>
                      <div className="w-14 flex justify-center">
                        <input
                          type="radio"
                          name="copyFieldKey"
                          checked={copyFieldKey === f.key}
                          onChange={() => setCopyFieldKey(f.key)}
                          onClick={() => { if (copyFieldKey === f.key) setCopyFieldKey(null) }}
                          className="accent-blue-500 cursor-pointer"
                          title="Use this field for Ctrl+C copy"
                        />
                      </div>
                      <div className="w-14 flex justify-center">
                        {(f.type === 'path' || f.type === 'url') && (
                          <input
                            type="radio"
                            name="openFieldKey"
                            checked={openFieldKey === f.key}
                            onChange={() => setOpenFieldKey(f.key)}
                            onClick={() => { if (openFieldKey === f.key) setOpenFieldKey(null) }}
                            className="accent-blue-500 cursor-pointer"
                            title="Open this field on double-click"
                          />
                        )}
                      </div>
                      {f.deletable ? (
                        <div className="flex items-center gap-1 w-14">
                          <button
                            type="button"
                            onClick={() => moveField(idx, -1)}
                            disabled={idx === 0}
                            className="text-gray-500 hover:text-gray-300 disabled:opacity-30 text-xs px-1"
                            title="Move up"
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            onClick={() => moveField(idx, 1)}
                            disabled={idx === fields.length - 1}
                            className="text-gray-500 hover:text-gray-300 disabled:opacity-30 text-xs px-1"
                            title="Move down"
                          >
                            ▼
                          </button>
                          <button
                            type="button"
                            onClick={() => { removeField(f.id); if (copyFieldKey === f.key) setCopyFieldKey(null); if (openFieldKey === f.key) setOpenFieldKey(null) }}
                            className="text-gray-500 hover:text-red-400 text-sm leading-none ml-1"
                            title="Remove field"
                          >
                            ×
                          </button>
                        </div>
                      ) : (
                        <span className="text-gray-600 text-xs w-14">🔒</span>
                      )}
                    </div>
                  ))}

                  {fields.length === 0 && (
                    <p className="text-xs text-gray-500 px-3 py-2">No custom fields yet.</p>
                  )}
                </div>

                {showAddField ? (
                  <div className="border border-blue-800/60 bg-blue-950/20 p-3 mt-2" style={{ borderRadius: 'var(--card-radius)' }}>
                    <div className="flex flex-col gap-2">
                      <div className="flex gap-2 items-end">
                        <div className="flex-1">
                          <label className="block text-xs text-gray-400 mb-1">Field name</label>
                          <input
                            autoFocus
                            value={pendingFieldName}
                            onChange={(e) => { setPendingFieldName(e.target.value); setPendingFieldError('') }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') { e.preventDefault(); handleAddFieldConfirm() }
                              else if (e.key === 'Escape') handleAddFieldCancel()
                            }}
                            className="w-full bg-gray-900 border border-gray-600 px-2 py-1 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
                            placeholder="e.g. API Endpoint"
                          />
                          {pendingFieldError && <p className="text-xs text-red-400 mt-0.5">{pendingFieldError}</p>}
                        </div>
                        <div>
                          <label className="block text-xs text-gray-400 mb-1">Type</label>
                          <select
                            value={pendingFieldType}
                            onChange={(e) => setPendingFieldType(e.target.value as TypeField['type'])}
                            className="bg-gray-900 border border-gray-600 px-2 py-1 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
                          >
                            {FIELD_TYPES.map((t) => (
                              <option key={t.value} value={t.value}>{t.label}</option>
                            ))}
                          </select>
                        </div>
                        <label className="flex items-center gap-1.5 text-xs text-gray-300 pb-[5px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pendingFieldRequired}
                            onChange={(e) => setPendingFieldRequired(e.target.checked)}
                            className="accent-blue-500"
                          />
                          Required
                        </label>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleAddFieldConfirm}
                          className="px-3 py-1 text-xs btn-primary"
                        >
                          Add field
                        </button>
                        <button
                          type="button"
                          onClick={handleAddFieldCancel}
                          className="px-3 py-1 text-xs text-gray-400 hover:text-gray-100"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowAddField(true)}
                    className="mt-2 text-xs text-blue-400 hover:text-blue-300"
                  >
                    + Add field
                  </button>
                )}
              </div>
            )}

            {projectId ? (
              <div className="flex flex-col gap-3">
                <div
                  className="px-3 py-2 text-xs text-amber-300 border border-amber-600/40 bg-amber-900/20"
                  style={{ borderRadius: 'var(--border-radius-sm)' }}
                >
                  <strong>Project context:</strong> changes here affect this type globally. Use <em>Local auto-include tags</em> below to add tags only for this project.
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1">
                    Global auto-include tags
                  </label>
                  <p className="text-xs text-gray-500 mb-2">Applied everywhere when a resource of this type is created.</p>
                  <TagInput value={autoTags} onChange={setAutoTags} placeholder="Add tag…" />
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1">
                    Local auto-include tags
                    <span className="ml-2 text-micro text-blue-400 normal-case font-normal">this project only</span>
                  </label>
                  <p className="text-xs text-gray-500 mb-2">Added on top of global tags, only when a resource is created in this project.</p>
                  <TagInput value={localAutoTags} onChange={setLocalAutoTags} placeholder="Add local tag…" />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-gray-400 mb-1">
                  Auto-apply tags <span className="text-gray-400">(optional)</span>
                </label>
                <p className="text-xs text-gray-500 mb-2">
                  These tags are automatically added to resources when they are created with this type.
                </p>
                <TagInput value={autoTags} onChange={setAutoTags} placeholder="Add tag…" />
              </div>
            )}

            <div className="flex gap-2 justify-end pt-1 flex-shrink-0">
              <button
                type="button"
                onClick={handleClose}
                className="px-3 py-1.5 text-sm text-gray-400 hover:text-gray-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-3 py-1.5 text-sm btn-primary"
              >
                {isNew ? 'Create' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}

// ── Delete confirm modal ──────────────────────────────────────────────────────

interface DeleteTypeModalProps {
  typeName: string
  resourceCount: number
  onConfirm: () => void
  onCancel: () => void
}

function DeleteTypeModal({ typeName, resourceCount, onConfirm, onCancel }: DeleteTypeModalProps) {
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onCancel}>
      <div className="bg-gray-800 border border-gray-700 w-[420px] p-5" style={{ borderRadius: 'var(--border-radius-lg)' }} onClick={(e) => e.stopPropagation()}>
        <h2 className="text-sm font-semibold text-gray-100 mb-3">Delete type</h2>
        <p className="text-sm text-gray-300 mb-5">
          Deleting <strong className="text-gray-100">{typeName}</strong> will permanently delete all{' '}
          <strong className="text-gray-100">{resourceCount}</strong>{' '}
          {resourceCount === 1 ? 'resource' : 'resources'} of this type. This cannot be undone.
        </p>
        <div className="flex gap-2 justify-end">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-sm text-gray-400 hover:text-gray-100"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="px-3 py-1.5 text-sm btn-danger"
          >
            Delete {resourceCount} {resourceCount === 1 ? 'resource' : 'resources'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Types page ────────────────────────────────────────────────────────────────

function matchesType(t: ResourceTypeDefinition, terms: string[]): boolean {
  return terms.every((term) => {
    const lc = term.toLowerCase()
    if (t.name.toLowerCase().includes(lc)) return true
    if (t.abbreviation.toLowerCase().includes(lc)) return true
    if (t.fields.some((f) => f.name.toLowerCase().includes(lc))) return true
    return false
  })
}

export function Types() {
  const { types, fetchTypes, updateType, deleteType, reorderTypes } = useTypeStore()
  const { removeResourcesByType } = useResourceStore()
  const { modalStack } = useUIStore()
  const [showEditor, setShowEditor] = useState(false)
  const [editorTarget, setEditorTarget] = useState<ResourceTypeDefinition | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ type: ResourceTypeDefinition; count: number } | null>(null)
  const hasFetched = useRef(false)

  const [searchActive, setSearchActive] = usePreservedState('types:searchActive', false)
  const [searchInitialKey, setSearchInitialKey] = useState('')
  const [searchTerms, setSearchTerms] = usePreservedState<string[]>('types:searchTerms', [])
  // Live chips/input of the search bar, mirrored via onStateChange so a
  // preserved mount can rehydrate the bar through its mount-only props
  const [searchBarState, setSearchBarState] = usePreservedState<{ chips: SearchChip[]; inputText: string } | null>('types:searchBar', null)
  const searchBarRef = useRef<ProjectSearchBarHandle>(null)

  // Row selection + click-timing for fast/slow double-click
  const [selectedTypeId, setSelectedTypeId] = usePreservedState<string | null>('types:selectedTypeId', null)
  const lastClickRef = useRef<{ id: string; time: number }>({ id: '', time: 0 })
  const selectedTypeIdRef = useRef(selectedTypeId)
  selectedTypeIdRef.current = selectedTypeId

  // Inline rename state
  const [renamingTypeId, setRenamingTypeId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameError, setRenameError] = useState('')
  const renamingTypeIdRef = useRef(renamingTypeId)
  renamingTypeIdRef.current = renamingTypeId

  const searchActiveRef = useRef(searchActive)
  searchActiveRef.current = searchActive
  const modalStackRef = useRef(modalStack)
  modalStackRef.current = modalStack

  // Drag-and-drop reorder — SortableJS
  const [isDragging, setIsDragging] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const sortableRef = useRef<Sortable | null>(null)

  // 3-pane layout
  const { openMenu, menuNode } = useContextMenu()
  const defaultPanelLayout = useMemo(() => loadTypePanelLayout() ?? { p1: 27, p2: 37, p3: 36 }, [])

  // Selected type + resources for panes 2 and 3
  const selectedType = useMemo(
    () => (selectedTypeId ? (types.find((t) => t.id === selectedTypeId) ?? null) : null),
    [selectedTypeId, types],
  )
  const typeStats = useTypeResources(selectedTypeId)

  // Pane 2/3 filter (project or group)
  const [filter, setFilter] = usePreservedState<TypeFilter | null>('types:filter', null)
  const filterRef = useRef(filter)
  filterRef.current = filter

  // Clear filter whenever the selected type changes (but not on a mount
  // that restored both selection and filter together)
  useEffectOnDepChange(() => { setFilter(null) }, [selectedTypeId])

  // Pane 1 scroll position — restore once the type list has rendered
  const p1Scroll = usePreservedScroll<HTMLDivElement>('types:p1Scroll', types.length > 0)

  useEffect(() => {
    if (!hasFetched.current) {
      hasFetched.current = true
      fetchTypes()
    }
  }, [])

  // Keep a ref to current filtered list so onEnd closure stays fresh
  const filteredTypesRef = useRef<typeof filteredTypes>([])

  // Init / destroy SortableJS when search toggles
  useEffect(() => {
    if (!listRef.current) return
    sortableRef.current?.destroy()
    sortableRef.current = null
    if (searchActive) return

    sortableRef.current = new Sortable(listRef.current, {
      animation: 150,
      easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
      ghostClass: 'type-dnd-ghost',
      dragClass: 'type-dnd-drag',
      filter: 'button, input',
      preventOnFilter: false,
      onStart: () => {
        setIsDragging(true)
        document.body.classList.add('grabbing-cursor')
      },
      onEnd: async (evt) => {
        setIsDragging(false)
        document.body.classList.remove('grabbing-cursor')
        const { oldIndex, newIndex } = evt
        if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return
        const ids = filteredTypesRef.current.map((t) => t.id)
        const [moved] = ids.splice(oldIndex, 1)
        ids.splice(newIndex, 0, moved)
        await reorderTypes(ids)
      },
    })

    return () => {
      sortableRef.current?.destroy()
      sortableRef.current = null
    }
  }, [searchActive])

  // Right-click during drag: prevent context menu and cancel via Escape
  useEffect(() => {
    if (!isDragging) return
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    }
    document.addEventListener('contextmenu', onContextMenu, true)
    return () => document.removeEventListener('contextmenu', onContextMenu, true)
  }, [isDragging])

  const deleteTargetRef = useRef(deleteTarget)
  deleteTargetRef.current = deleteTarget
  const typesRef = useRef(types)
  typesRef.current = types

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (modalStackRef.current.length > 0 || deleteTargetRef.current !== null) return
      const target = e.target as HTMLElement
      const isInputFocused =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable

      if (e.key === 'Escape' && filterRef.current && !searchActiveRef.current && !isInputFocused) {
        e.preventDefault()
        setFilter(null)
        return
      }

      if (e.key === 'Escape' && searchActiveRef.current && !isInputFocused) {
        e.preventDefault()
        setSearchActive(false)
        setSearchTerms([])
        setSearchInitialKey('')
        setSearchBarState(null)
        return
      }
      if (e.key === 'F2' && selectedTypeIdRef.current && !renamingTypeIdRef.current && !isInputFocused) {
        e.preventDefault()
        const t = typesRef.current.find((type) => type.id === selectedTypeIdRef.current)
        if (t && t.id !== 'unassigned') startRename(t)
        return
      }

      if (e.ctrlKey && e.key === 'v' && !isInputFocused) {
        e.preventDefault()
        navigator.clipboard.readText().then((text) => {
          const trimmed = text.trim()
          if (!trimmed) return
          if (searchActiveRef.current) {
            searchBarRef.current?.focusAndAppend(trimmed)
          } else {
            setSearchInitialKey(trimmed)
            setSearchActive(true)
          }
        }).catch(() => {})
        return
      }

      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return
      if (searchActiveRef.current) {
        if (!isInputFocused) {
          e.preventDefault()
          searchBarRef.current?.focusAndAppend(e.key)
        }
        return
      }
      if (isInputFocused) return
      e.preventDefault()
      setSearchInitialKey(e.key)
      setSearchActive(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  function handleSearchDismiss() {
    setSearchActive(false)
    setSearchTerms([])
    setSearchInitialKey('')
    setSearchBarState(null)
  }

  function startRename(t: ResourceTypeDefinition) {
    setSelectedTypeId(t.id)
    setRenamingTypeId(t.id)
    setRenameDraft(t.name)
    setRenameError('')
  }

  const commitRename = useCallback(async () => {
    if (!renamingTypeId) return
    const trimmed = renameDraft.trim()
    const t = types.find((type) => type.id === renamingTypeId)
    if (!t) { setRenamingTypeId(null); return }
    if (!trimmed || trimmed === t.name) { setRenamingTypeId(null); setRenameError(''); return }
    if (types.some((type) => type.id !== renamingTypeId && type.name.toLowerCase() === trimmed.toLowerCase())) {
      setRenameError('Name already in use')
      return
    }
    await updateType(renamingTypeId, { name: trimmed })
    fetchTypes()
    setRenamingTypeId(null)
    setRenameError('')
  }, [renamingTypeId, renameDraft, types])

  function handleRowClick(t: ResourceTypeDefinition) {
    if (renamingTypeId === t.id) return
    const now = Date.now()
    const last = lastClickRef.current

    if (last.id === t.id) {
      const elapsed = now - last.time
      lastClickRef.current = { id: '', time: 0 }
      if (elapsed < 300) {
        if (t.id !== 'unassigned') openEdit(t)
        return
      } else if (elapsed <= 800) {
        if (t.id !== 'unassigned') startRename(t)
        return
      }
    }

    lastClickRef.current = { id: t.id, time: now }
    setSelectedTypeId(t.id)
  }

  function openNew() {
    setEditorTarget(null)
    setShowEditor(true)
  }

  function openEdit(t: ResourceTypeDefinition) {
    setEditorTarget(t)
    setShowEditor(true)
  }

  function closeEditor() {
    setShowEditor(false)
    setEditorTarget(null)
  }

  async function handleDeleteClick(t: ResourceTypeDefinition) {
    const count = await api.getResourceCountByType(t.id)
    if (count === 0) {
      await deleteType(t.id)
      fetchTypes()
      return
    }
    setDeleteTarget({ type: t, count })
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return
    await api.deleteResourcesByType(deleteTarget.type.id)
    removeResourcesByType(deleteTarget.type.id)
    await deleteType(deleteTarget.type.id)
    setDeleteTarget(null)
  }

  const activeTerms = searchTerms.map((t) => t.trim().toLowerCase()).filter(Boolean)

  const typesForSearch = useMemo<{ id: string; name: string }[]>(
    () => types.filter((t) => t.id !== 'unassigned').map((t) => ({ id: t.id, name: t.name })),
    [types],
  )
  const visibleTypes = types.filter((t) => t.id !== 'unassigned')
  const filteredTypes = activeTerms.length > 0
    ? visibleTypes.filter((t) => matchesType(t, activeTerms))
    : visibleTypes
  filteredTypesRef.current = filteredTypes
  const unassigned = types.find((t) => t.id === 'unassigned')

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {menuNode}
      <PageBanner
        icon={<LayersIcon size={16} color="var(--clr-text-muted)" />}
        title="Resource Types"
        summary="Customise resource types and fields"
        searchActive={searchActive}
        searchSlot={
          <ProjectSearchBar
            ref={searchBarRef}
            initialValue={searchInitialKey || searchBarState?.inputText || ''}
            initialChips={searchBarState?.chips}
            resourceTags={typesForSearch}
            onTermsChange={({ phrase, tag }) => setSearchTerms([...phrase, ...tag])}
            onStateChange={(chips, inputText) => setSearchBarState({ chips, inputText })}
            onDismiss={handleSearchDismiss}
            placeholder="Search types, abbreviations, fields…"
          />
        }
        actions={
          <button
            onClick={openNew}
            className="text-xs btn-primary px-3 py-1.5"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            + New type
          </button>
        }
      />

      <Group
        orientation="horizontal"
        defaultLayout={defaultPanelLayout}
        onLayoutChanged={(layout) => {
          try { localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(layout)) } catch {}
        }}
        className="flex-1 overflow-hidden"
      >
        {/* Pane 1 — Type list */}
        <Panel id="p1" minSize="160px" className="flex flex-col overflow-hidden">
          <div ref={p1Scroll.ref} onScroll={p1Scroll.onScroll} className="flex-1 min-h-0 [scrollbar-gutter:stable] overflow-y-auto flex flex-col">
          <div className="flex items-center gap-1.5 px-3 pt-2.5 pb-1">
            <span className="text-micro text-gray-500 uppercase tracking-wide flex-1">
              {searchActive ? 'Search results' : 'Drag to reorder'}
            </span>
            <span
              title="Order matters: types appear in this sequence in resource-type dropdowns and in the project panel. The first type is the default when creating a new resource."
              className="flex-shrink-0 cursor-help"
              style={{ color: 'var(--clr-text-dim)' }}
            >
              <InfoIcon size={12} />
            </span>
          </div>
          <div ref={listRef} className="pt-1">
            {filteredTypes.map((t) => {
              const isSelected = selectedTypeId === t.id
              const isRenaming = renamingTypeId === t.id
              return (
                <div
                  key={t.id}
                  className="select-none flex items-center gap-3 px-3 py-2.5 border-b border-gray-700/60 last:border-b-0 cursor-pointer"
                  style={{ backgroundColor: isSelected ? `${t.color}22` : undefined }}
                  onClick={() => handleRowClick(t)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    openMenu(e, [
                      { kind: 'action', label: 'Edit', onClick: () => openEdit(t) },
                      { kind: 'separator' },
                      { kind: 'action', label: 'Delete', danger: true, onClick: () => { void handleDeleteClick(t) } },
                    ])
                  }}
                >
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: t.color }} />
                  <TypeBadge abbreviation={t.abbreviation} color={t.color} />
                  {isRenaming ? (
                    <div className="flex-1 flex flex-col min-w-0">
                      <input
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => { setRenameDraft(e.target.value); setRenameError('') }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') { e.preventDefault(); void commitRename() }
                          else if (e.key === 'Escape') { setRenamingTypeId(null); setRenameError('') }
                        }}
                        onBlur={commitRename}
                        className="bg-gray-900 border border-blue-500 px-2 py-0.5 text-sm text-gray-100 focus:outline-none"
                        onClick={(e) => e.stopPropagation()}
                      />
                      {renameError && <p className="text-micro text-red-400 mt-0.5">{renameError}</p>}
                    </div>
                  ) : (
                    <span className="flex-1 text-sm text-gray-200">{t.name}</span>
                  )}
                </div>
              )
            })}
          </div>

          {/* Unassigned — always at bottom, not sortable */}
          {unassigned && (activeTerms.length === 0 || matchesType(unassigned, activeTerms)) && (
                <div
                className="select-none flex items-center gap-3 px-3 py-2.5 border-b border-gray-700/60 opacity-60 cursor-pointer"
                style={{ backgroundColor: selectedTypeId === unassigned.id ? `${unassigned.color}22` : undefined }}
                onClick={() => handleRowClick(unassigned)}
              >
                <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: unassigned.color }} />
                <TypeBadge abbreviation={unassigned.abbreviation} color={unassigned.color} />
                <span className="flex-1 text-sm text-gray-200">{unassigned.name}</span>
              </div>
          )}

          {activeTerms.length > 0 && filteredTypes.length === 0 && (
            <p className="text-sm text-gray-500 px-3 py-2">No types match your search.</p>
          )}
          {activeTerms.length === 0 && visibleTypes.length === 0 && (
            <p className="text-sm text-gray-500 px-3 mt-2">No types yet. Create one to get started.</p>
          )}
          </div>
        </Panel>

        <Separator className="w-1 flex-none bg-gray-700/40 hover:bg-blue-500/30 transition-colors cursor-col-resize" />

        {/* Pane 2 — Used in */}
        <Panel id="p2" minSize="20%" className="[scrollbar-gutter:stable] flex flex-col">
          <TypeUsedInPane
            selectedTypeId={selectedTypeId}
            typeStats={typeStats}
            filter={filter}
            onFilterChange={setFilter}
          />
        </Panel>

        <Separator className="w-1 flex-none bg-gray-700/40 hover:bg-blue-500/30 transition-colors cursor-col-resize" />

        {/* Pane 3 — Resources */}
        <Panel id="p3" minSize="160px" className="[scrollbar-gutter:stable] flex flex-col">
          <TypeResourcesPane
            selectedTypeId={selectedTypeId}
            selectedType={selectedType}
            typeStats={typeStats}
            searchTerms={activeTerms}
            filter={filter}
            onClearFilter={() => setFilter(null)}
          />
        </Panel>
      </Group>

      {showEditor && (
        <TypeEditor
          typeToEdit={editorTarget}
          onClose={closeEditor}
          onSaved={() => {
            closeEditor()
            fetchTypes()
          }}
        />
      )}

      {deleteTarget && (
        <DeleteTypeModal
          typeName={deleteTarget.type.name}
          resourceCount={deleteTarget.count}
          onConfirm={handleDeleteConfirm}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
