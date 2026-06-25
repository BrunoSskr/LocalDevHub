import React, { useEffect, useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { useUIStore } from '../../store/uiStore'
import { useResourceStore } from '../../store/resourceStore'
import { api } from '../../utils/ipc'
import { ConfirmDialog } from '../common/ConfirmDialog'
import { MissingFilePrompt } from '../resources/MissingFilePrompt'
import { TagInput } from '../common/TagInput'
import { LinkedFilesList, type LinkedPath } from '../common/LinkedFilesList'
import { copyWithNotification } from '../../utils/clipboard'
import { DEFAULT_TYPE_COLOR } from '../../utils/colors'
import { NoteToolbar, NOTE_EDITOR_EXTENSIONS } from '../resources/NoteEditor'
import { RESOURCE_TYPE_COLORS } from '../../utils/resourceTypeColors'
import { useTypeStore } from '../../store/typeStore'
import { InlineTextField, InlineTextArea } from '../common/InlineEditField'
import { StarIcon } from '../common/Icon'
import { useContextMenu, type MenuItemDef } from '../common/ContextMenu'
import { dispatchAction } from '../../utils/contextMenuBus'
import type { Resource, UpdateResourceInput } from '../../types'



function formatDate(ts: number | null): string {
  if (!ts) return 'Never'
  return new Date(ts).toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

// ─── Credential field (masked display + reveal toggle + inline edit) ──────────

function InlineCredentialField({
  value,
  onSave,
}: {
  value: string
  onSave: (v: string) => Promise<void>
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [revealed, setRevealed] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { if (!isEditing) setDraft(value) }, [value, isEditing])
  useEffect(() => {
    if (isEditing && ref.current) {
      ref.current.focus()
      grow(ref.current)
    }
  }, [isEditing])

  function grow(el: HTMLTextAreaElement) {
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }

  const isDirty = draft !== value

  async function handleBlur() {
    setIsEditing(false)
    if (draft !== value) await onSave(draft)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { setDraft(value); setIsEditing(false) }
  }

  if (isEditing) {
    return (
      <textarea
        ref={ref}
        value={draft}
        onChange={(e) => { setDraft(e.target.value); grow(e.target) }}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        placeholder="Enter credentials…"
        className={`w-full bg-gray-800 px-2 py-1 font-mono text-xs text-gray-100 focus:outline-none resize-none overflow-hidden ${
          isDirty ? 'border border-blue-500' : 'border border-gray-600'
        }`}
        style={{ borderRadius: 'var(--border-radius-md)' }}
        rows={3}
      />
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        onClick={() => setIsEditing(true)}
        title="Click to edit"
        className="px-2 py-1.5 -mx-2 cursor-text hover:bg-white/5 transition-none font-mono text-xs text-gray-300 break-all bg-gray-800/60 border border-gray-700/60"
        style={{ borderRadius: 'var(--border-radius-md)' }}
      >
        {value
          ? (revealed ? value : '•'.repeat(Math.min(value.length, 48)))
          : <span style={{ fontSize: '13px', color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>Click to add credentials…</span>
        }
      </div>
      {value && (
        <div className="flex gap-3">
          <button
            onClick={() => setRevealed((r) => !r)}
            className="text-xs text-blue-400 hover:text-blue-300"
          >
            {revealed ? 'Hide' : 'Reveal'}
          </button>
          <button
            onClick={async () => {
              await copyWithNotification(value)
              setRevealed(true)
              setTimeout(() => setRevealed(false), 1500)
            }}
            className="text-xs text-gray-400 hover:text-gray-200 transition-none"
          >
            Copy
          </button>
        </div>
      )}
    </div>
  )
}

// ─── Inline Markdown editor for notes ────────────────────────────────────────

function InlineNoteEditor({
  value,
  onSave,
}: {
  value: string
  onSave: (v: string) => Promise<void>
}) {
  const [isEditing, setIsEditing] = useState(false)
  const savedRef = useRef(value)
  const wrapperRef = useRef<HTMLDivElement>(null)

  const editor = useEditor({
    extensions: NOTE_EDITOR_EXTENSIONS,
    content: value || '',
    editable: false,
  })

  // Sync external value changes (same resource updated externally, not while editing)
  useEffect(() => {
    if (editor && !isEditing) {
      editor.commands.setContent(value || '')
      savedRef.current = value
    }
  }, [value])

  // Escape cancels edit
  useEffect(() => {
    if (!isEditing || !editor) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        editor!.commands.setContent(savedRef.current || '')
        editor!.setEditable(false)
        setIsEditing(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isEditing, editor])

  async function save() {
    if (!editor) return
    const md = (editor.storage as any).markdown.getMarkdown() as string
    editor.setEditable(false)
    setIsEditing(false)
    if (md !== savedRef.current) {
      savedRef.current = md
      await onSave(md)
    }
  }

  function activate() {
    if (isEditing || !editor) return
    editor.setEditable(true)
    setIsEditing(true)
    requestAnimationFrame(() => editor.commands.focus('end'))
  }

  if (!editor) return null

  return (
    <div
      ref={wrapperRef}
      onBlur={(e) => {
        if (!isEditing) return
        if (wrapperRef.current?.contains(e.relatedTarget as Node)) return
        save()
      }}
    >
      {isEditing && <NoteToolbar editor={editor} />}
      <div
        onClick={activate}
        title={isEditing ? undefined : 'Click to edit'}
        className={
          isEditing
            ? 'border border-gray-600'
            : '-mx-2 px-2 py-0.5 cursor-text hover:bg-white/5 rounded-sm transition-none'
        }
      >
        {!value && !isEditing && (
          <span style={{ fontSize: '13px', color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>Click to add content…</span>
        )}
        <div className="note-editor" style={{ minHeight: '120px', maxHeight: 'none', overflow: 'visible' }}>
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  )
}

// ─── Inline path field (text + browse button) ─────────────────────────────────

function InlinePathField({
  value,
  onSave,
}: {
  value: string
  onSave: (v: string) => Promise<void>
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => { if (!isEditing) setDraft(value) }, [value, isEditing])
  useEffect(() => {
    if (isEditing) { ref.current?.focus(); ref.current?.select() }
  }, [isEditing])

  const isDirty = draft !== value

  async function commit() {
    setIsEditing(false)
    if (draft.trim() !== value) await onSave(draft.trim())
  }

  async function handleBrowse() {
    const p = await api.selectFile()
    if (!p) return
    setIsEditing(false)
    await onSave(p)
  }

  if (isEditing) {
    return (
      <div className="flex gap-1">
        <input
          ref={ref}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => {
            if (e.relatedTarget && e.currentTarget.parentElement?.contains(e.relatedTarget as Node)) return
            commit()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { setDraft(value); setIsEditing(false) }
            else if (e.key === 'Enter') { e.preventDefault(); ref.current?.blur() }
          }}
          className={`flex-1 min-w-0 bg-gray-800 px-2 py-0.5 text-xs font-mono text-gray-200 focus:outline-none ${
            isDirty ? 'border border-blue-500' : 'border border-gray-600'
          }`}
        />
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleBrowse}
          className="text-xs text-gray-400 hover:text-blue-400 px-1.5 py-0.5 border border-gray-700 hover:border-blue-600 flex-shrink-0"
        >
          Browse
        </button>
      </div>
    )
  }

  return (
    <div
      onClick={() => setIsEditing(true)}
      title="Click to edit"
      className="px-2 py-0.5 -mx-2 cursor-text rounded-sm hover:bg-white/5 transition-none font-mono break-all"
      style={{ fontSize: '13px', color: 'var(--color-text-primary)' }}
    >
      {value || <span style={{ fontSize: '13px', color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>No path set</span>}
    </div>
  )
}

// ─── Field section wrapper (label + content) ──────────────────────────────────

function Section({
  label,
  children,
  innerRef,
}: {
  label: string
  children: React.ReactNode
  innerRef?: (el: HTMLDivElement | null) => void
}) {
  return (
    <div ref={innerRef} style={{ position: 'relative', overflow: 'hidden', padding: '10px', borderRadius: 'var(--border-radius-md)', marginBottom: '8px' }}>
      <p style={{ fontSize: '11px', fontWeight: 500, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '3px' }}>{label}</p>
      {children}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function MetadataPanel() {
  const { selectedResourceId, selectResource, animationTarget, setAnimationTarget, setProjectInfoPanelOpen, showCopyNotification, showErrorNotification, setEditingResource } = useUIStore()
  const { resourcesByProject, deleteResource, updateResource, toggleFavourite } = useResourceStore()
  const { types } = useTypeStore()
  const { openMenu, menuNode } = useContextMenu()
  const [resource, setResource] = useState<Resource | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Refs to field sections keyed by field key — used to flash matching fields
  const fieldSectionRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  function fieldRef(key: string) {
    return (el: HTMLDivElement | null) => {
      if (el) fieldSectionRefs.current.set(key, el)
      else fieldSectionRefs.current.delete(key)
    }
  }

  // Tags editing
  const [tagsEditing, setTagsEditing] = useState(false)
  const [draftTags, setDraftTags] = useState<string[]>([])

  useEffect(() => {
    if (!selectedResourceId) { setResource(null); return }
    for (const resources of Object.values(resourcesByProject)) {
      const found = resources.find((r) => r.id === selectedResourceId)
      if (found) { setResource(found); return }
    }
    api.getResourceById(selectedResourceId).then(setResource)
  }, [selectedResourceId, resourcesByProject])

  // Flash matched field sections when animationTarget has non-empty matchedFields and fromSearch is true
  useEffect(() => {
    if (!animationTarget || animationTarget.resourceId !== resource?.id) return
    if (!animationTarget.fromSearch) return
    if (animationTarget.matchedFields.length === 0) return
    const typeDef = types.find((t) => t.id === resource?.type)
    const color = typeDef?.color ?? RESOURCE_TYPE_COLORS[resource?.type ?? ''] ?? DEFAULT_TYPE_COLOR
    for (const key of animationTarget.matchedFields) {
      const container = fieldSectionRefs.current.get(key)
      if (!container) continue
      const overlay = document.createElement('div')
      overlay.style.cssText = `position:absolute;inset:0;background-color:${color};pointer-events:none;z-index:10;border-radius:var(--border-radius-md);animation:fieldFlash 1000ms ease-in-out forwards`
      container.appendChild(overlay)
      overlay.addEventListener('animationend', () => overlay.remove(), { once: true })
    }
  }, [animationTarget?.trigger, animationTarget?.resourceId, resource?.id])


  if (!resource) return null

  const typeDef = types.find((t) => t.id === resource.type)
  const typeColor = typeDef?.color ?? RESOURCE_TYPE_COLORS[resource.type] ?? DEFAULT_TYPE_COLOR
  const isUnassigned = resource.type === 'unassigned'

  async function save(data: UpdateResourceInput) {
    await updateResource(resource!.id, data)
  }

  async function handleDelete() {
    await deleteResource(resource!.id)
    selectResource(null)
  }

  // ─ Tags ─
  function activateTags() {
    setDraftTags(resource!.tags.map((t) => t.name))
    setTagsEditing(true)
  }

  async function handleTagsBlur(e: React.FocusEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setTagsEditing(false)
    const current = resource!.tags.map((t) => t.name).sort().join(',')
    const next = [...draftTags].sort().join(',')
    if (current !== next) {
      // The resource-updated data event patches the store with the new tags
      await api.setResourceTags(resource!.id, draftTags)
    }
  }

  return (
    <div
      className="bg-gray-900 border-l border-gray-700"
      style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
    >
      {menuNode}
      {/* Header — type label + inline name + actions */}
      <div className="px-4 py-3 border-b border-gray-700" style={{ flexShrink: 0 }}>
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-micro text-gray-500 uppercase tracking-wider mb-0.5">
              {typeDef?.name ?? resource.type}
            </p>
            <InlineTextField
              value={resource.name}
              onSave={(v) => save({ name: v })}
              placeholder="Resource name"
              textClass="text-sm font-semibold text-gray-100"
              required
              truncate
            />
          </div>
          <div className="flex items-center gap-2 flex-shrink-0 pt-1">
            <button
              onClick={() => { selectResource(null); setProjectInfoPanelOpen(false) }}
              className="text-gray-400 hover:text-gray-100 text-xl leading-none w-5 h-5 flex items-center justify-center"
            >
              ×
            </button>
          </div>
        </div>

        {/* Favourite button — hidden for unassigned */}
        {!isUnassigned && (
          <div className="flex gap-2 mt-2">
            <button
              onClick={() => toggleFavourite(resource.id)}
              className="flex items-center gap-1.5 px-2 py-1 text-xs border transition-none"
              style={resource.isFavourite ? {
                color: typeColor,
                borderColor: `${typeColor}60`,
                backgroundColor: `${typeColor}14`,
              } : {
                color: 'var(--clr-text-muted)',
                borderColor: 'var(--clr-border)',
                backgroundColor: 'transparent',
              }}
            >
              <StarIcon size={11} filled={resource.isFavourite} color={resource.isFavourite ? typeColor : 'var(--clr-text-muted)'} />
              Favourite
            </button>
          </div>
        )}
      </div>

      {/* Scrollable content */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 16px' }}>

        {/* ── Tags (all types) — always first ── */}
        <Section label="Tags">
          {tagsEditing ? (
            <div onBlur={handleTagsBlur} tabIndex={-1} className="focus:outline-none">
              <TagInput value={draftTags} onChange={setDraftTags} />
            </div>
          ) : (
            <div
              onClick={activateTags}
              title="Click to edit tags"
              className="flex flex-wrap gap-1 min-h-[26px] px-2 py-1 -mx-2 cursor-text rounded-sm hover:bg-white/5 transition-none"
            >
              {resource.tags.length > 0 ? (
                resource.tags.map((t) => (
                  <span key={t.id} className="text-sm bg-gray-700 text-gray-300 px-2 py-0.5" style={{ borderRadius: 'var(--border-radius-sm)' }}>
                    #{t.name}
                  </span>
                ))
              ) : (
                <span style={{ fontSize: '13px', color: 'var(--color-text-tertiary)', fontStyle: 'italic' }}>Add tags…</span>
              )}
            </div>
          )}
        </Section>

        {/* ── All type fields (driven by field definitions) ── */}
        {typeDef && typeDef.fields.map((field) => {
          const isContentField = field.key === 'content'
          const nsKey = `${resource.type}__${field.key}`
          const currentValue = isContentField
            ? resource.content
            : (resource.extra?.[nsKey] ?? resource.extra?.[field.key] ?? '')

          async function saveField(v: string) {
            if (isContentField) {
              await save({ content: v })
            } else {
              const extra = { ...resource!.extra }
              if (v) extra[nsKey] = v
              else delete extra[nsKey]
              await save({ extra })
            }
          }

          if (field.type === 'linked_files') {
            const filePaths: LinkedPath[] = (() => {
              try { return currentValue ? JSON.parse(currentValue) : [] } catch { return [] }
            })()
            return (
              <div key={field.id} ref={fieldRef(field.key)} style={{ position: 'relative', overflow: 'hidden', padding: '10px', borderRadius: 'var(--border-radius-md)' }}>
                <p style={{ fontSize: '11px', fontWeight: 500, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '3px' }}>{field.name}</p>
                <LinkedFilesList
                  paths={filePaths}
                  onChange={(paths) => saveField(JSON.stringify(paths))}
                  accentColor={typeColor}
                />
              </div>
            )
          }

          if (field.type === 'linked_resources') {
            const linkedIds: string[] = (() => {
              try { return currentValue ? JSON.parse(currentValue) : [] } catch { return [] }
            })()
            const projectResources = resourcesByProject[resource.projectId] ?? []
            const linkedResources = linkedIds
              .map((id) => projectResources.find((r) => r.id === id))
              .filter((r): r is NonNullable<typeof r> => r != null)

            async function removeLinkedResource(idToRemove: string) {
              const next = linkedIds.filter((id) => id !== idToRemove)
              await saveField(next.length ? JSON.stringify(next) : '')
            }

            return (
              <div key={field.id} ref={fieldRef(field.key)} style={{ padding: '10px' }}>
                <p style={{ fontSize: '11px', fontWeight: 500, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '6px' }}>{field.name}</p>
                <div className="flex flex-col gap-1">
                  {linkedResources.map((lr) => {
                    const lrTypeDef = types.find((t) => t.id === lr.type)
                    const lrTypeColor = lrTypeDef?.color ?? RESOURCE_TYPE_COLORS[lr.type] ?? DEFAULT_TYPE_COLOR
                    return (
                      <div
                        key={lr.id}
                        className="flex items-stretch group"
                        style={{
                          borderLeft: `3px solid ${lrTypeColor}`,
                          backgroundColor: `${lrTypeColor}0D`,
                          borderRadius: 'var(--border-radius-sm)',
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          const lrOpenKey = lrTypeDef?.openFieldKey
                          const lrOpenField = lrOpenKey ? lrTypeDef?.fields.find((f) => f.key === lrOpenKey) : undefined
                          const lrOpenValue = !lrOpenKey ? '' : lrOpenKey === 'content'
                            ? lr.content
                            : (lr.extra?.[`${lr.type}__${lrOpenKey}`] ?? lr.extra?.[lrOpenKey] ?? '')
                          const lrCopyKey = lrTypeDef?.copyFieldKey ?? undefined
                          const lrCopyField = lrCopyKey ? lrTypeDef?.fields.find((f) => f.key === lrCopyKey) : undefined

                          const lrItems: MenuItemDef[] = []
                          if (lrOpenKey && lrOpenField && lrOpenValue) {
                            lrItems.push({
                              kind: 'action',
                              label: 'Open',
                              onClick: async () => {
                                if (lrOpenField.type === 'path') {
                                  const result = await api.openPath(lrOpenValue)
                                  if (result && 'error' in result) showCopyNotification(result.error, 'warning')
                                } else if (lrOpenField.type === 'url') {
                                  if (!lrOpenValue.startsWith('http://') && !lrOpenValue.startsWith('https://')) {
                                    showCopyNotification('URL must start with http:// or https://', 'warning'); return
                                  }
                                  const result = await api.openExternal(lrOpenValue)
                                  if (result && 'error' in result) showCopyNotification(result.error, 'warning')
                                }
                              },
                            })
                            if (lrOpenField.type === 'path') {
                              lrItems.push({
                                kind: 'action',
                                label: 'Reveal in Explorer',
                                onClick: async () => {
                                  const result = await api.showInFolder(lrOpenValue)
                                  if (result && 'error' in result) showCopyNotification(result.error, 'warning')
                                },
                              })
                            }
                            lrItems.push({ kind: 'separator' })
                          }
                          lrItems.push(
                            { kind: 'action', label: 'Edit', onClick: () => setEditingResource(lr.id) },
                            { kind: 'action', label: 'Copy name', onClick: async () => {
                              await api.copyToClipboard(lr.name)
                              showCopyNotification(lr.name)
                            }},
                          )
                          if (lrCopyKey && lrCopyField) {
                            const lrCopyValue = lrCopyKey === 'content'
                              ? lr.content
                              : (lr.extra?.[`${lr.type}__${lrCopyKey}`] ?? lr.extra?.[lrCopyKey] ?? '')
                            if (lrCopyValue) {
                              lrItems.push({
                                kind: 'action',
                                label: `Copy ${lrCopyField.name}`,
                                onClick: async () => {
                                  await api.copyToClipboard(lrCopyValue)
                                  showCopyNotification(lrCopyValue)
                                },
                              })
                            }
                          }
                          lrItems.push(
                            { kind: 'separator' },
                            { kind: 'action', label: 'Remove link', danger: true, onClick: () => removeLinkedResource(lr.id) },
                          )
                          openMenu(e, lrItems)
                        }}
                      >
                        <button
                          className="flex-1 text-left px-2 py-1.5 min-w-0 hover:bg-white/5 transition-none"
                          onClick={(e) => {
                            if (e.detail === 2) return
                            setAnimationTarget({ resourceId: lr.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
                          }}
                          onDoubleClick={() => {
                            selectResource(lr.id)
                            setAnimationTarget({ resourceId: lr.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
                          }}
                        >
                          <p className="text-xs font-medium text-gray-100 truncate">{lr.name}</p>
                          {lr.description && (
                            <p className="text-micro text-gray-400 truncate mt-0.5">{lr.description}</p>
                          )}
                        </button>
                        <button
                          onClick={() => removeLinkedResource(lr.id)}
                          className="px-1.5 text-gray-600 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-none flex-shrink-0 flex items-center"
                          title="Remove link"
                        >
                          ×
                        </button>
                      </div>
                    )
                  })}
                  {linkedResources.length === 0 && (
                    <p className="text-xs text-gray-300">No linked resources. Drag a resource from another type group onto this one.</p>
                  )}
                </div>
              </div>
            )
          }

          if (field.type === 'path') {
            return (
              <React.Fragment key={field.id}>
                {isContentField && resource.isMissing && (
                  <MissingFilePrompt
                    resource={resource}
                    onPathUpdated={() => {}}
                    onRemoved={() => selectResource(null)}
                  />
                )}
                <Section label={field.name} innerRef={fieldRef(field.key)}>
                  <InlinePathField value={currentValue} onSave={saveField} />
                  {currentValue && !resource.isMissing && (
                    <div className="flex items-center gap-3 mt-0.5">
                      <button
                        onClick={async () => {
                          const result = await api.openPath(currentValue)
                          if (result && 'error' in result) showCopyNotification(result.error, 'warning')
                        }}
                        className="text-xs text-blue-400 hover:text-blue-300"
                      >
                        Open
                      </button>
                      <button
                        onClick={async () => {
                          const result = await api.showInFolder(currentValue)
                          if (result && 'error' in result) showCopyNotification(result.error, 'warning')
                        }}
                        className="text-xs text-gray-400 hover:text-gray-200"
                      >
                        Reveal
                      </button>
                    </div>
                  )}
                  {isContentField && resource.fileId && (
                    <p className="text-micro text-gray-400 mt-1 leading-relaxed">
                      Move tracking works within the same drive. Moving files between drives requires updating the path manually.
                    </p>
                  )}
                </Section>
              </React.Fragment>
            )
          }

          if (field.type === 'url') {
            return (
              <Section key={field.id} label={field.name} innerRef={fieldRef(field.key)}>
                <InlineTextField
                  value={currentValue}
                  onSave={saveField}
                  placeholder="https://…"
                  textClass="text-sm text-blue-400 break-all"
                />
                {currentValue && (
                  <div className="flex items-center gap-3 mt-0.5">
                    <button
                      onClick={async () => {
                        if (!currentValue.startsWith('http://') && !currentValue.startsWith('https://')) {
                          showCopyNotification('URL must start with http:// or https://', 'warning')
                          return
                        }
                        const result = await api.openExternal(currentValue)
                        if (result && 'error' in result) showCopyNotification(result.error, 'warning')
                      }}
                      className="text-xs text-blue-400 hover:text-blue-300"
                    >
                      Open
                    </button>
                  </div>
                )}
              </Section>
            )
          }

          if (field.hidden) {
            return (
              <Section key={field.id} label={field.name} innerRef={fieldRef(field.key)}>
                <InlineCredentialField value={currentValue} onSave={saveField} />
              </Section>
            )
          }

          if (field.renderMarkdown) {
            return (
              <Section key={field.id} label={field.name} innerRef={fieldRef(field.key)}>
                <InlineNoteEditor
                  key={resource.id}
                  value={currentValue}
                  onSave={saveField}
                />
              </Section>
            )
          }

          return (
            <Section key={field.id} label={field.name} innerRef={fieldRef(field.key)}>
              {field.type === 'textarea' ? (
                <InlineTextArea value={currentValue} onSave={saveField} />
              ) : (
                <InlineTextField
                  value={currentValue}
                  onSave={saveField}
                  textClass="text-sm text-gray-100"
                />
              )}
            </Section>
          )
        })}

        {/* ── Description (all types) ── */}
        <Section label="Description">
          <InlineTextField
            value={resource.description}
            onSave={(v) => save({ description: v })}
            placeholder="Add description…"
            textClass="text-sm text-gray-100"
          />
        </Section>

        {/* ── File info (shown when resource has a path field with file metadata) ── */}
        {resource.fileSize !== null && typeDef?.fields.some((f) => f.type === 'path') && (
          <Section label="File info">
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2">
                <span className="text-micro text-gray-500 w-16">Size</span>
                <span className="text-micro text-gray-300">{formatFileSize(resource.fileSize!)}</span>
              </div>
              {resource.fileCreatedAt !== null && (
                <div className="flex items-center gap-2">
                  <span className="text-micro text-gray-500 w-16">Created</span>
                  <span className="text-micro text-gray-300">{formatDate(resource.fileCreatedAt)}</span>
                </div>
              )}
              {resource.fileModifiedAt !== null && (
                <div className="flex items-center gap-2">
                  <span className="text-micro text-gray-500 w-16">Modified</span>
                  <span className="text-micro text-gray-300">{formatDate(resource.fileModifiedAt)}</span>
                </div>
              )}
            </div>
          </Section>
        )}

        {/* ── Timestamps (scrollable, not pinned) ── */}
        <div className="pb-1">
          <p className="text-micro text-gray-400">Created {formatDate(resource.createdAt)}</p>
          <p className="text-micro text-gray-400">Last accessed {formatDate(resource.lastAccessedAt)}</p>
        </div>
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title="Delete resource"
          message={`Delete "${resource.name}"? This action cannot be undone.`}
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  )
}
