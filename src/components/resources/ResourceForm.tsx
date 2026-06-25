import React, { useState } from 'react'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { api } from '../../utils/ipc'
import { useResourceStore } from '../../store/resourceStore'
import { useUIStore } from '../../store/uiStore'
import { useTypeStore } from '../../store/typeStore'
import { TagInput } from '../common/TagInput'
import { FileRefFields } from './types/FileRefFields'
import { LinkFields } from './types/LinkFields'
import { CredentialFields } from './types/CredentialFields'
import { NoteFields } from './types/NoteFields'
import { LinkedFilesList, type LinkedPath } from '../common/LinkedFilesList'
import { TypeDropdown } from '../common/TypeDropdown'
import { XIcon } from '../common/Icon'
import type { Resource, ResourceType, ResourceTypeDefinition } from '../../types'

function parseLinkedPaths(raw: string | undefined): LinkedPath[] {
  if (!raw) return []
  try { return JSON.parse(raw) } catch { return [] }
}

// Namespaced extra key helpers
function nsKey(typeId: string, fieldKey: string): string {
  return `${typeId}__${fieldKey}`
}
function nsGet(extra: Record<string, string>, typeId: string, fieldKey: string): string {
  return extra[nsKey(typeId, fieldKey)] ?? extra[fieldKey] ?? ''
}

// ── Custom type field renderer ────────────────────────────────────────────────

interface CustomFieldsProps {
  typeDef: ResourceTypeDefinition
  allExtra: Record<string, string>
  onExtraChange: (nsKey: string, value: string) => void
}

function PathFieldInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  async function browse() {
    const p = await api.selectFile()
    if (p) onChange(p)
  }
  return (
    <div className="flex gap-2">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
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
  )
}

function CustomTypeFields({ typeDef, allExtra, onExtraChange }: CustomFieldsProps) {
  const builtinRenderedKeys = new Set(['content', 'linked_paths', 'how_to_run'])
  return (
    <>
      {typeDef.fields
        .filter((f) => !builtinRenderedKeys.has(f.key))
        .map((f) => {
          const key = nsKey(typeDef.id, f.key)
          const value = allExtra[key] ?? allExtra[f.key] ?? ''

          if (f.type === 'linked_files') {
            const paths: LinkedPath[] = (() => {
              try { return value ? JSON.parse(value) : [] } catch { return [] }
            })()
            return (
              <div key={f.id}>
                <LinkedFilesList
                  paths={paths}
                  onChange={(updated) => onExtraChange(key, JSON.stringify(updated))}
                />
              </div>
            )
          }

          if (f.type === 'linked_resources') {
            return (
              <div key={f.id}>
                <label className="block text-xs text-gray-400 mb-1">{f.name}</label>
                <p className="text-xs text-gray-400 italic">Link resources by dragging one onto another in the project view.</p>
              </div>
            )
          }

          return (
            <div key={f.id}>
              <label className="block text-xs text-gray-400 mb-1">
                {f.name}
                {f.required && <span className="text-red-400 ml-1">*</span>}
              </label>
              {f.type === 'textarea' ? (
                <textarea
                  value={value}
                  onChange={(e) => onExtraChange(key, e.target.value)}
                  rows={3}
                  className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400 resize-none"
                />
              ) : f.type === 'path' ? (
                <PathFieldInput value={value} onChange={(v) => onExtraChange(key, v)} />
              ) : f.type === 'url' ? (
                <input
                  value={value}
                  onChange={(e) => onExtraChange(key, e.target.value)}
                  className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
                  placeholder="https://…"
                />
              ) : (
                <input
                  value={value}
                  onChange={(e) => onExtraChange(key, e.target.value)}
                  className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
                />
              )}
            </div>
          )
        })}
    </>
  )
}

// ── ResourceForm ──────────────────────────────────────────────────────────────

interface Props {
  projectId: string
  resource?: Resource
  initialType?: string
  onClose: () => void
  onSaved: () => void
}

export function ResourceForm({ projectId, resource, initialType: initialTypeProp, onClose, onSaved }: Props) {
  const isEdit = !!resource
  const trapRef = useFocusTrap<HTMLDivElement>(true)
  const { createResource, updateResource } = useResourceStore()
  const dismissAttention = useUIStore((s) => s.dismissAttention)
  const { types, fetchTypes } = useTypeStore()

  const initialType: ResourceType = (resource?.type ?? initialTypeProp ?? 'file') as ResourceType

  // All namespaced extra — persists values for each type independently
  const [allExtra, setAllExtra] = useState<Record<string, string>>(
    () => resource?.extra ? { ...resource.extra } : {}
  )

  const [type, setType] = useState<ResourceType>(initialType)
  const [originalType] = useState<ResourceType>(initialType)
  const [name, setName] = useState(resource?.name ?? '')
  const [description, setDescription] = useState(resource?.description ?? '')

  // Content: for existing resources, prefer the raw content column (it's always current type's content)
  const [content, setContent] = useState(resource?.content ?? '')

  // how_to_run: namespaced read with backward compat
  const [howToRun, setHowToRun] = useState(
    () => nsGet(resource?.extra ?? {}, 'file', 'how_to_run')
  )

  // linked_paths: namespaced read with backward compat for current type
  const [linkedPaths, setLinkedPaths] = useState<LinkedPath[]>(() =>
    parseLinkedPaths(nsGet(resource?.extra ?? {}, initialType, 'linked_paths') || resource?.extra?.linked_paths)
  )

  const [tags, setTags] = useState<string[]>(resource?.tags.map((t) => t.name) ?? [])
  const [suggestedTags, setSuggestedTags] = useState<string[]>([])
  const [nameError, setNameError] = useState('')
  const [contentError, setContentError] = useState('')
  const [saving, setSaving] = useState(false)

  React.useEffect(() => {
    if (types.length === 0) fetchTypes()
    if (isEdit) {
      api.getSuggestedTags(projectId, undefined, resource!.type).then(setSuggestedTags)
    } else {
      api.getSuggestedTags(projectId).then(setSuggestedTags)
    }
  }, [])

  const typeDef = types.find((t) => t.id === type)
  const isBuiltinType = typeDef?.isBuiltin ?? ['file', 'link', 'credential', 'note', 'unassigned'].includes(type)

  function setExtraKey(key: string, value: string) {
    setAllExtra((prev) => ({ ...prev, [key]: value }))
  }

  // When type changes: stash current values then restore new type's values
  function handleTypeChange(newTypeId: string) {
    const updated = { ...allExtra }

    // Stash current type's content and type-specific extras
    updated[nsKey(type, 'content')] = content
    if (type === 'file' && howToRun) updated[nsKey('file', 'how_to_run')] = howToRun
    if ((type === 'note' || type === 'credential') && linkedPaths.length > 0) {
      updated[nsKey(type, 'linked_paths')] = JSON.stringify(linkedPaths)
    }

    // Restore new type's values
    const newContent = updated[nsKey(newTypeId, 'content')] ?? ''
    const newHowToRun = updated[nsKey('file', 'how_to_run')] ?? updated['how_to_run'] ?? ''
    const newLinkedPaths = parseLinkedPaths(
      updated[nsKey(newTypeId, 'linked_paths')] ?? ''
    )

    setAllExtra(updated)
    setType(newTypeId)
    setContent(newContent)
    setHowToRun(newHowToRun)
    setLinkedPaths(newLinkedPaths)
    setContentError('')
  }

  function validate(): boolean {
    let ok = true
    if (!name.trim()) {
      setNameError('Name is required')
      ok = false
    }
    if (type === 'link' && content && !content.match(/^https?:\/\//)) {
      setContentError('URL must start with http:// or https://')
      ok = false
    }
    return ok
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!validate()) return
    setSaving(true)
    try {
      // Build the final extra: start from all stashed namespaced values
      const finalExtra: Record<string, string> = { ...allExtra }

      // Write current type's values with namespace
      finalExtra[nsKey(type, 'content')] = content
      if (type === 'file') {
        if (howToRun) finalExtra[nsKey('file', 'how_to_run')] = howToRun
      }
      if (type === 'note' || type === 'credential') {
        if (linkedPaths.length > 0) finalExtra[nsKey(type, 'linked_paths')] = JSON.stringify(linkedPaths)
      }

      let savedId: string
      // Tags applied by the IPC layer (e.g. type.autoTags on create or
      // type-change) must be preserved — otherwise the unconditional
      // setResourceTags below would wipe them.
      const originalTagNames = resource?.tags.map((t) => t.name) ?? []
      let autoTagsAdded: string[] = []
      if (isEdit) {
        const clearWatcher = resource.addedViaWatcher ? true : undefined
        const r = await updateResource(resource.id, {
          ...(type !== originalType ? { type } : {}),
          name: name.trim(),
          description,
          content,
          extra: finalExtra,
          clearAddedViaWatcher: clearWatcher,
        })
        if (clearWatcher) dismissAttention(resource.id)
        savedId = r.id
        autoTagsAdded = r.tags.map((t) => t.name).filter((n) => !originalTagNames.includes(n))
      } else {
        const r = await createResource({ projectId, type, name: name.trim(), description, content, extra: finalExtra })
        savedId = r.id
        autoTagsAdded = r.tags.map((t) => t.name)
      }
      const mergedTags = [...new Set([...tags, ...autoTagsAdded])]
      await api.setResourceTags(savedId, mergedTags)
      onSaved()
    } finally {
      setSaving(false)
    }
  }

  const contentField = typeDef?.fields.find((f) => f.key === 'content')
  const isCustomNonBuiltin = typeDef != null && type !== 'unassigned'

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div ref={trapRef} role="dialog" aria-modal="true" className="bg-gray-800 border border-gray-700 w-[480px] max-h-[90vh] flex flex-col overflow-hidden" style={{ borderRadius: 'var(--border-radius-lg)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-700 flex-shrink-0">
          <h2 className="text-sm font-semibold text-gray-100">
            {isEdit ? 'Edit resource' : 'New resource'}
          </h2>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-100 flex items-center">
            <XIcon size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-5 overflow-y-auto [scrollbar-gutter:stable]">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Type</label>
            <TypeDropdown
              value={type}
              types={types}
              onChange={handleTypeChange}
            />
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">Name</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => { setName(e.target.value); setNameError('') }}
              className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
              placeholder="Resource name"
            />
            {nameError && <p className="text-xs text-red-400 mt-1">{nameError}</p>}
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">Description <span className="text-gray-400">(optional)</span></label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
              placeholder="Short description"
            />
          </div>

          {/* Built-in type specific fields */}
          {type === 'file' && (
            <FileRefFields
              content={content}
              onContentChange={(v) => setContent(v)}
              howToRun={howToRun}
              onHowToRunChange={setHowToRun}
            />
          )}
          {type === 'link' && (
            <LinkFields
              content={content}
              onChange={(v) => { setContent(v); setContentError('') }}
              error={contentError}
            />
          )}
          {type === 'credential' && (
            <CredentialFields content={content} onChange={setContent} />
          )}
          {type === 'note' && (
            <NoteFields content={content} onChange={setContent} />
          )}
          {(type === 'credential' || type === 'note') && (
            <LinkedFilesList paths={linkedPaths} onChange={setLinkedPaths} />
          )}

          {/* Custom type fields */}
          {isCustomNonBuiltin && (
            <>
              {contentField && !isBuiltinType && (
                <div>
                  <label className="block text-xs text-gray-400 mb-1">
                    {contentField.name}
                    {contentField.required && <span className="text-red-400 ml-1">*</span>}
                  </label>
                  {contentField.type === 'textarea' ? (
                    <textarea
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      rows={3}
                      className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400 resize-none"
                    />
                  ) : contentField.type === 'path' ? (
                    <PathFieldInput value={content} onChange={setContent} />
                  ) : contentField.type === 'url' ? (
                    <input
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
                      placeholder="https://…"
                    />
                  ) : (
                    <input
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      className="w-full bg-gray-900 border border-gray-600 px-2 py-1.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
                    />
                  )}
                </div>
              )}
              <CustomTypeFields
                typeDef={typeDef}
                allExtra={allExtra}
                onExtraChange={setExtraKey}
              />
            </>
          )}

          <div>
            <label className="block text-xs text-gray-400 mb-1">Tags</label>
            <TagInput value={tags} onChange={setTags} />
            {suggestedTags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {suggestedTags.map((t) => {
                  const selected = tags.includes(t)
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() =>
                        setTags((prev) =>
                          selected ? prev.filter((x) => x !== t) : [...prev, t],
                        )
                      }
                      className={`text-xs px-1.5 py-0.5 border ${
                        selected
                          ? 'bg-blue-900/40 border-blue-500 text-blue-300'
                          : 'bg-gray-800 border-gray-700 text-gray-400 hover:border-blue-500 hover:text-blue-400'
                      }`}
                    >
                      #{t}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="flex gap-2 justify-end pt-1 flex-shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-sm btn-ghost"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3 py-1.5 text-sm btn-primary"
            >
              {isEdit ? 'Save' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
