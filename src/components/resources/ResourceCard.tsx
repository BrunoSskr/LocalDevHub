import React, { useEffect, useRef, useState } from 'react'
import { useUIStore } from '../../store/uiStore'
import { useResourceStore } from '../../store/resourceStore'
import { useTypeStore } from '../../store/typeStore'
import { api } from '../../utils/ipc'
import { getDragState } from '../../utils/dragState'
import { useContextMenu, type MenuItemDef } from '../common/ContextMenu'
import { dispatchAction } from '../../utils/contextMenuBus'
import { ConfirmDialog } from '../common/ConfirmDialog'
import { Highlight } from '../common/Highlight'
import { TypeBadge } from '../common/TypeBadge'
import { RESOURCE_TYPE_COLORS } from '../../utils/resourceTypeColors'
import { DEFAULT_TYPE_COLOR } from '../../utils/colors'
import { StarIcon } from '../common/Icon'
import type { FieldMatchReason } from '../../utils/searchUtils'
import type { Resource, Project } from '../../types'


interface Props {
  resource: Resource
  project?: Project
  onTagClick?: (tagId: string) => void
  activeTagIds?: string[]
  activeTerms?: string[]
  isProjectDragging?: boolean
  isNoteDropTarget?: boolean
  isDimmed?: boolean
  hideTags?: boolean
  onNoteHoverStart?: () => void
  onNoteHoverEnd?: () => void
  onNoteDropHandled?: () => void
  projectIndicator?: { name: string; color: string }
  matchReason?: FieldMatchReason
  // When provided (even empty array), triggers flash on click.
  // Empty array → flash the card. Non-empty → flash metadata panel fields (not the card).
  flashMatchedFields?: string[]
  isMultiSelected?: boolean
  isAnyMultiSelected?: boolean
  onMultiSelectToggle?: (id: string, shiftKey: boolean) => void
  onClearMultiSelect?: () => void
  softenBorder?: boolean
  isJustDropped?: boolean
}

export function ResourceCard({ resource, onTagClick, activeTagIds = [], activeTerms = [], isProjectDragging = false, isNoteDropTarget = false, isDimmed = false, hideTags = false, onNoteHoverStart, onNoteHoverEnd, onNoteDropHandled, projectIndicator, matchReason, flashMatchedFields, isMultiSelected = false, isAnyMultiSelected = false, onMultiSelectToggle, onClearMultiSelect, softenBorder = false, isJustDropped = false }: Props) {
  // Narrow selectors (design §9 performance guard): selector-less destructures
  // subscribe to the entire store, so every live-update patch — including ones
  // for other projects — would re-render every mounted card. Zustand action
  // references are stable, so selecting them never triggers renders.
  const selectedResourceId = useUIStore((s) => s.selectedResourceId)
  const animationTarget = useUIStore((s) => s.animationTarget)
  const selectResource = useUIStore((s) => s.selectResource)
  const setEditingResource = useUIStore((s) => s.setEditingResource)
  const markResourceDeleted = useUIStore((s) => s.markResourceDeleted)
  const dismissAttention = useUIStore((s) => s.dismissAttention)
  const setAnimationTarget = useUIStore((s) => s.setAnimationTarget)
  const setActivePage = useUIStore((s) => s.setActivePage)
  const updateResource = useResourceStore((s) => s.updateResource)
  const deleteResource = useResourceStore((s) => s.deleteResource)
  const toggleFavourite = useResourceStore((s) => s.toggleFavourite)
  const types = useTypeStore((s) => s.types)
  const { openMenu, menuNode } = useContextMenu()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [isRenaming, setIsRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)
  const [isHovered, setIsHovered] = useState(false)
  const [isProjectChipHovered, setIsProjectChipHovered] = useState(false)
  const [isLinkDragOver, setIsLinkDragOver] = useState(false)
  const noteDragCounter = useRef(0)
  const linkDragCounter = useRef(0)
  const cardRef = useRef<HTMLDivElement>(null)
  const clickTimerRef = useRef<ReturnType<typeof setTimeout>>()
  const isSelected = selectedResourceId === resource.id
  const needsAttention = resource.addedViaWatcher

  const typeDef = types.find((t) => t.id === resource.type)
  const typeColor = typeDef?.color ?? RESOURCE_TYPE_COLORS[resource.type] ?? DEFAULT_TYPE_COLOR
  const isUnassigned = resource.type === 'unassigned'

  const borderColor = resource.isMissing ? 'var(--color-error)' : needsAttention ? 'var(--color-attention)' : typeColor
  const chainBottomBorder = resource.isMissing ? 'color-mix(in srgb, var(--color-error) 38%, transparent)' : needsAttention ? 'color-mix(in srgb, var(--color-attention) 38%, transparent)' : `${typeColor}38`
  const baseBgColor = resource.isMissing
    ? 'color-mix(in srgb, var(--color-error) 3%, transparent)'
    : needsAttention
    ? 'color-mix(in srgb, var(--color-attention) 3%, transparent)'
    : resource.isFavourite
    ? `${typeColor}14`
    : `${typeColor}0A`

  // Flash card only when animationTarget points to this resource with no matched fields.
  // (Non-empty matchedFields → MetadataPanel flashes those field sections instead.)
  useEffect(() => {
    if (!animationTarget || animationTarget.resourceId !== resource.id) return
    if (animationTarget.matchedFields.length > 0) return
    const el = cardRef.current
    if (!el) return
    const rafId = requestAnimationFrame(() => {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      el.classList.add('resource-card-highlight')
      el.addEventListener('animationend', () => {
        el.classList.remove('resource-card-highlight')
        setAnimationTarget(null)
      }, { once: true })
    })
    return () => cancelAnimationFrame(rafId)
  }, [animationTarget?.trigger, animationTarget?.resourceId, resource.id])

  // Two-pulse flash when a resource was just dropped via Windows drag-and-drop
  useEffect(() => {
    if (!isJustDropped) return
    const el = cardRef.current
    if (!el) return
    const rafId = requestAnimationFrame(() => {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      el.classList.add('resource-card-drop-flash')
      el.addEventListener('animationend', () => el.classList.remove('resource-card-drop-flash'), { once: true })
    })
    return () => cancelAnimationFrame(rafId)
  }, [isJustDropped])

  // Reset local drag-over state when any drag ends, to survive drops on non-accepting targets
  const onNoteHoverEndRef = useRef(onNoteHoverEnd)
  onNoteHoverEndRef.current = onNoteHoverEnd
  useEffect(() => {
    function onDragEnd() {
      linkDragCounter.current = 0
      setIsLinkDragOver(false)
      noteDragCounter.current = 0
      onNoteHoverEndRef.current?.()
    }
    document.addEventListener('dragend', onDragEnd)
    return () => document.removeEventListener('dragend', onDragEnd)
  }, [])

  const markStyle: React.CSSProperties = activeTerms.length > 0
    ? { borderBottom: `2px solid ${typeColor}99` }
    : {}

  function handleClick(e: React.MouseEvent) {
    // Second click of a double-click sequence — let dblclick handler take over
    if (e.detail === 2) return

    if ((e.ctrlKey || e.metaKey) && onMultiSelectToggle) {
      e.stopPropagation()
      onMultiSelectToggle(resource.id, false)
      return
    }
    if (e.shiftKey && onMultiSelectToggle) {
      e.stopPropagation()
      onMultiSelectToggle(resource.id, true)
      return
    }
    onClearMultiSelect?.()
    if (isSelected) {
      // Delay deselect so a double-click on an already-selected resource
      // doesn't briefly close the info panel before the action fires.
      clearTimeout(clickTimerRef.current)
      clickTimerRef.current = setTimeout(() => selectResource(null), 200)
      return
    }
    selectResource(resource.id)
    api.touchResource(resource.id)
    if (flashMatchedFields !== undefined) {
      setAnimationTarget({
        resourceId: resource.id,
        matchedFields: flashMatchedFields,
        trigger: Date.now(),
        fromSearch: true,
      })
    } else {
      setAnimationTarget(null)
    }
  }

  async function handleDoubleClick() {
    clearTimeout(clickTimerRef.current)
    if (isUnassigned) return
    if (typeDef?.openFieldKey) {
      const openKey = typeDef.openFieldKey
      const openField = typeDef.fields.find((f) => f.key === openKey)
      if (!openField) return
      const value = openKey === 'content'
        ? resource.content
        : (resource.extra[`${resource.type}__${openKey}`] ?? resource.extra[openKey] ?? '')
      if (!value) {
        useUIStore.getState().showCopyNotification('No path or URL set', 'warning')
        return
      }
      let result: { success: true } | { error: string } | undefined
      if (openField?.type === 'path') {
        result = await api.openPath(value)
      } else if (openField?.type === 'url') {
        if (!value.startsWith('http://') && !value.startsWith('https://')) {
          useUIStore.getState().showCopyNotification('URL must start with http:// or https://', 'warning')
          return
        }
        result = await api.openExternal(value)
      }
      if (result && 'error' in result) useUIStore.getState().showCopyNotification(result.error, 'warning')
    }
  }

  useEffect(() => {
    if (isRenaming) renameInputRef.current?.focus()
  }, [isRenaming])

  async function confirmRename() {
    const trimmed = renameValue.trim()
    setIsRenaming(false)
    setRenameValue('')
    if (!trimmed || trimmed === resource.name) return
    await updateResource(resource.id, { name: trimmed })
  }

  function cancelRename() {
    setIsRenaming(false)
    setRenameValue('')
  }

  function handleContextMenu(e: React.MouseEvent) {
    if (isRenaming) return
    e.preventDefault()
    e.stopPropagation()
    if (isAnyMultiSelected) return

    const openKey = typeDef?.openFieldKey
    const openField = openKey ? typeDef?.fields.find((f) => f.key === openKey) : undefined
    const openValue = !openKey ? '' : openKey === 'content'
      ? resource.content
      : (resource.extra?.[`${resource.type}__${openKey}`] ?? resource.extra?.[openKey] ?? '')
    const copyKey = typeDef?.copyFieldKey
    const copyField = copyKey ? typeDef?.fields.find((f) => f.key === copyKey) : undefined

    if (isUnassigned) {
      openMenu(e, [
        { kind: 'action', label: 'Edit (assign type)', onClick: () => setEditingResource(resource.id) },
        { kind: 'separator' },
        { kind: 'action', label: 'Delete', danger: true, onClick: () => dispatchAction('confirmDelete', resource.id, { name: resource.name }) },
      ])
      return
    }

    const items: MenuItemDef[] = []

    if (openKey && openField) {
      items.push({
        kind: 'action',
        label: 'Open',
        onClick: async () => {
          if (!openValue) { useUIStore.getState().showCopyNotification('No path or URL set', 'warning'); return }
          if (openField.type === 'path') {
            const result = await api.openPath(openValue)
            if (result && 'error' in result) useUIStore.getState().showCopyNotification(result.error, 'warning')
          } else if (openField.type === 'url') {
            if (!openValue.startsWith('http://') && !openValue.startsWith('https://')) {
              useUIStore.getState().showCopyNotification('URL must start with http:// or https://', 'warning'); return
            }
            const result = await api.openExternal(openValue)
            if (result && 'error' in result) useUIStore.getState().showCopyNotification(result.error, 'warning')
          } else {
            selectResource(resource.id)
          }
        },
      })
      if (openField.type === 'path' && openValue) {
        items.push({
          kind: 'action',
          label: 'Reveal in Explorer',
          onClick: async () => {
            const result = await api.showInFolder(openValue)
            if (result && 'error' in result) useUIStore.getState().showCopyNotification(result.error, 'warning')
          },
        })
      }
      items.push({ kind: 'separator' })
    }

    items.push(
      { kind: 'action', label: 'Rename', onClick: () => { setIsRenaming(true); setRenameValue(resource.name) } },
      { kind: 'action', label: 'Edit', onClick: () => setEditingResource(resource.id) },
      { kind: 'action', label: 'Copy name', onClick: async () => {
        await api.copyToClipboard(resource.name)
        useUIStore.getState().showCopyNotification(resource.name)
      }},
    )

    if (copyKey && copyField) {
      items.push({
        kind: 'action',
        label: `Copy ${copyField.name}`,
        onClick: async () => {
          let value: string
          if (copyKey === 'name') value = resource.name
          else if (copyKey === 'content') value = resource.content
          else value = resource.extra?.[`${resource.type}__${copyKey}`] ?? resource.extra?.[copyKey] ?? ''
          if (!value) { useUIStore.getState().showCopyNotification('Nothing to copy', 'warning'); return }
          if (value.trimStart().startsWith('[')) {
            try {
              const parsed = JSON.parse(value) as unknown
              if (Array.isArray(parsed) && parsed.length > 0 && typeof (parsed[0] as Record<string, unknown>)?.path === 'string') {
                const paths = (parsed as { path: string; kind: string }[]).map((e) => e.path).filter(Boolean)
                if (paths.length) {
                  await api.copyToClipboard(paths.join('\n'))
                  useUIStore.getState().showCopyNotification(paths.length === 1 ? `Path copied: ${paths[0]}` : `Copied: ${paths.length} paths`)
                  return
                }
              }
            } catch {}
          }
          await api.copyToClipboard(value)
          useUIStore.getState().showCopyNotification(value)
        },
      })
    }

    items.push(
      { kind: 'separator' },
      { kind: 'action', label: resource.isFavourite ? 'Remove from favourites' : 'Add to favourites', onClick: () => { void toggleFavourite(resource.id) } },
      { kind: 'separator' },
      { kind: 'action', label: 'Delete', danger: true, onClick: () => dispatchAction('confirmDelete', resource.id, { name: resource.name }) },
    )

    openMenu(e, items)
  }

  async function handleSave(e: React.MouseEvent) {
    e.stopPropagation()
    await updateResource(resource.id, { clearAddedViaWatcher: true })
    dismissAttention(resource.id)
  }

  function handleEdit(e: React.MouseEvent) {
    e.stopPropagation()
    setEditingResource(resource.id)
  }

  async function handleIgnore(e: React.MouseEvent) {
    e.stopPropagation()
    await deleteResource(resource.id)
    markResourceDeleted(resource.id)
    dismissAttention(resource.id)
  }

  async function handleUpdatePath(e: React.MouseEvent) {
    e.stopPropagation()
    const newPath = await api.selectFile()
    if (!newPath) return
    await updateResource(resource.id, { content: newPath, isMissing: false })
  }

  async function handleRemove() {
    await deleteResource(resource.id)
    markResourceDeleted(resource.id)
    dismissAttention(resource.id)
  }

  async function handleToggleFavourite(e: React.MouseEvent) {
    e.stopPropagation()
    await toggleFavourite(resource.id)
  }

  const showButtons = resource.addedViaWatcher || resource.isMissing

  // ─── Note drag-to-link handlers ───────────────────────────────────────────
  function handleNoteDragEnter(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    noteDragCounter.current++
    onNoteHoverStart?.()
  }

  function handleNoteDragLeave() {
    noteDragCounter.current--
    if (noteDragCounter.current <= 0) {
      noteDragCounter.current = 0
      onNoteHoverEnd?.()
    }
  }

  function handleNoteDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.stopPropagation()
    e.preventDefault()
    e.dataTransfer.dropEffect = 'link'
  }

  async function handleNoteDrop(e: React.DragEvent) {
    e.stopPropagation()
    e.preventDefault()
    noteDragCounter.current = 0

    const files = Array.from(e.dataTransfer.files)
    if (!files.length) return

    const linkedFilesField = typeDef?.fields.find((f) => f.type === 'linked_files')
    if (!linkedFilesField) return

    const nsKey = `${resource.type}__${linkedFilesField.key}`
    let existing: Array<{ path: string; kind: string }> = []
    try { existing = JSON.parse(resource.extra?.[nsKey] ?? resource.extra?.linked_paths ?? '[]') } catch {}

    const existingPaths = new Set(existing.map((lp) => lp.path))
    const newEntries = files
      .map((f) => ({ path: api.getPathForFile(f), kind: f.name.includes('.') ? 'file' : 'folder' }))
      .filter((e) => !existingPaths.has(e.path))

    if (newEntries.length) {
      await updateResource(resource.id, {
        extra: { ...resource.extra, [nsKey]: JSON.stringify([...existing, ...newEntries]) },
      })
    }
    onNoteDropHandled?.()
    selectResource(resource.id)
    // Step 1: scroll card into view + card flash (mirrors executeSingleClick navigation)
    setAnimationTarget({ resourceId: resource.id, matchedFields: [], trigger: Date.now(), fromSearch: false })
    // Step 2: flash the linked_files field in MetadataPanel after the card flash settles
    const fieldKey = linkedFilesField.key
    const resourceId = resource.id
    setTimeout(() => {
      setAnimationTarget({ resourceId, matchedFields: [fieldKey], trigger: Date.now(), fromSearch: true })
    }, 700)
  }

  function getLinkDropField() {
    const dragState = getDragState()
    if (!dragState) return null
    if (dragState.typeId === resource.type) return null
    if (dragState.resourceId === resource.id) return null
    const myTypeDef = types.find((t) => t.id === resource.type)
    return myTypeDef?.fields.find((f) => f.type === 'linked_resources') ?? null
  }

  function handleLinkDragEnter(e: React.DragEvent) {
    if (e.dataTransfer.types.includes('Files')) return
    if (!getLinkDropField()) return
    linkDragCounter.current++
    setIsLinkDragOver(true)
  }

  function handleLinkDragOver(e: React.DragEvent) {
    if (e.dataTransfer.types.includes('Files')) return
    if (!getLinkDropField()) return
    e.preventDefault()
  }

  function handleLinkDragLeave() {
    linkDragCounter.current--
    if (linkDragCounter.current <= 0) {
      linkDragCounter.current = 0
      setIsLinkDragOver(false)
    }
  }

  async function handleLinkDrop(e: React.DragEvent) {
    linkDragCounter.current = 0
    setIsLinkDragOver(false)
    if (e.dataTransfer.types.includes('Files')) return
    const dragState = getDragState()
    if (!dragState) return
    const field = getLinkDropField()
    if (!field) return
    e.preventDefault()
    e.stopPropagation()
    const nsKey = `${resource.type}__${field.key}`
    let existing: string[] = []
    try { existing = JSON.parse(resource.extra?.[nsKey] ?? '[]') } catch {}
    if (!existing.includes(dragState.resourceId)) {
      await updateResource(resource.id, { extra: { ...resource.extra, [nsKey]: JSON.stringify([...existing, dragState.resourceId]) } })
    }
  }

  const abbreviation = typeDef?.abbreviation ?? '?'
  const hasLinkedFilesField = typeDef?.fields.some((f) => f.type === 'linked_files') ?? false

  return (
    <>
      {menuNode}
      <div
        ref={cardRef}
        className="resource-card relative w-full px-3 py-2.5 text-left border-b border-gray-700/50 transition-none cursor-pointer"
        style={{
          '--rc-highlight-from': baseBgColor,
          '--rc-highlight-peak': `${typeColor}40`,
          borderLeft: softenBorder
            ? 'none'
            : isUnassigned
            ? `4px dashed ${borderColor}`
            : `4px solid ${borderColor}`,
          borderBottom: softenBorder ? `1px solid ${chainBottomBorder}` : undefined,
          backgroundColor: isLinkDragOver
            ? `${typeColor}28`
            : isMultiSelected
            ? `${typeColor}30`
            : isSelected
            ? (softenBorder ? `${typeColor}2E` : 'var(--bg-elevated)')
            : isHovered
            ? (softenBorder ? `${typeColor}1E` : 'var(--rc-card-hover-bg, var(--bg-elevated))')
            : baseBgColor,
          outline: isLinkDragOver ? `2px solid ${typeColor}` : undefined,
          opacity: isDimmed ? 0.5 : isUnassigned ? 0.8 : isAnyMultiSelected && !isMultiSelected ? 0.7 : 1,
          transition: 'opacity 150ms ease',
        } as React.CSSProperties}
        onDragEnter={(e) => {
          handleLinkDragEnter(e)
          if (hasLinkedFilesField) handleNoteDragEnter(e)
        }}
        onDragOver={(e) => {
          handleLinkDragOver(e)
          if (hasLinkedFilesField) handleNoteDragOver(e)
        }}
        onDragLeave={() => {
          handleLinkDragLeave()
          if (hasLinkedFilesField) handleNoteDragLeave()
        }}
        onDrop={async (e) => {
          if (e.dataTransfer.types.includes('Files') && hasLinkedFilesField) {
            await handleNoteDrop(e)
          } else {
            await handleLinkDrop(e)
          }
        }}
        onMouseDown={(e) => { if (e.shiftKey) e.preventDefault() }}
        onClick={isRenaming ? undefined : handleClick}
        onDoubleClick={isRenaming ? undefined : handleDoubleClick}
        onContextMenu={handleContextMenu}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {isAnyMultiSelected && (
          <div
            className="absolute flex items-center justify-center z-10"
            style={{
              top: 7,
              left: 5,
              width: 13,
              height: 13,
              backgroundColor: isMultiSelected ? typeColor : 'transparent',
              border: `1px solid ${isMultiSelected ? typeColor : 'var(--clr-text-dim)'}`,
              borderRadius: '3px',
            }}
          >
            {isMultiSelected && (
              <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                <path d="M1 4L3 6L7 2" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </div>
        )}
        <div className="flex items-start gap-3">
          {/* Abbreviation badge — hidden in project view (type shown by group header) */}
          {!softenBorder && <TypeBadge abbreviation={abbreviation} color={typeColor} className="mt-0.5" />}

          <div className="flex-1 min-w-0">
            {/* Name + status badges */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {isRenaming ? (
                <input
                  ref={renameInputRef}
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') void confirmRename(); if (e.key === 'Escape') cancelRename() }}
                  onBlur={() => { void confirmRename() }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-gray-900 border border-blue-500 px-1 py-0 text-sm text-gray-100 focus:outline-none min-w-0 flex-1"
                  style={{ maxWidth: 300 }}
                />
              ) : (
              <span className={`text-sm truncate ${resource.isMissing ? 'text-red-400' : isUnassigned ? 'text-gray-400' : 'text-gray-200'}`}>
                <Highlight text={resource.name} terms={activeTerms} markStyle={markStyle} />
              </span>
              )}
              {resource.isMissing && (
                <span className="text-micro text-red-400 bg-red-900/30 border border-red-700/50 px-1 py-px flex-shrink-0" style={{ borderRadius: 'var(--border-radius-sm)' }}>
                  missing
                </span>
              )}
              {needsAttention && !resource.isMissing && (
                <span className="text-micro text-amber-400 bg-amber-900/30 border border-amber-700/50 px-1 py-px flex-shrink-0" style={{ borderRadius: 'var(--border-radius-sm)' }}>
                  needs attention
                </span>
              )}
            </div>

            {/* Description */}
            {resource.description && (
              <p className="text-xs text-gray-400 mt-0.5 line-clamp-2">
                <Highlight text={resource.description} terms={activeTerms} markStyle={markStyle} />
              </p>
            )}

            {/* Field match reason (search results only, when match is not in name/description/tags) */}
            {matchReason && (
              <p className="text-micro italic mt-0.5" style={{ color: 'var(--clr-text-micro)' }}>
                Matched in: {matchReason.fieldName} &rarr; &ldquo;<Highlight text={matchReason.excerpt} terms={activeTerms} markStyle={markStyle} />&rdquo;
              </p>
            )}

            {/* Action buttons (missing / needs attention cards) */}
            {showButtons && (
              <div className="flex items-center gap-1 flex-wrap mt-1.5">
                {resource.isMissing ? (
                  <>
                    <button
                      onClick={handleUpdatePath}
                      className="text-xs text-gray-400 hover:text-blue-400 px-1.5 py-0.5 border border-gray-700 hover:border-blue-600"
                    >
                      Update path
                    </button>
                    <button
                      onClick={handleIgnore}
                      className="text-xs text-gray-400 hover:text-red-400 px-1.5 py-0.5 border border-gray-700 hover:border-red-600"
                    >
                      Ignore
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setConfirmRemove(true) }}
                      className="text-xs text-gray-400 hover:text-red-400 px-1.5 py-0.5 border border-gray-700 hover:border-red-600"
                    >
                      Remove
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={handleSave}
                      className="text-xs text-gray-400 hover:text-green-400 px-1.5 py-0.5 border border-gray-700 hover:border-green-600"
                    >
                      Save
                    </button>
                    <button
                      onClick={handleEdit}
                      className="text-xs text-gray-400 hover:text-blue-400 px-1.5 py-0.5 border border-gray-700 hover:border-blue-600"
                    >
                      Edit
                    </button>
                    <button
                      onClick={handleIgnore}
                      className="text-xs text-gray-400 hover:text-red-400 px-1.5 py-0.5 border border-gray-700 hover:border-red-600"
                    >
                      Ignore
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Project chip (search mode) — above tags */}
            {projectIndicator && !isUnassigned && (
              <div className="mt-1.5">
                <div
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation()
                    setActivePage({ type: 'project', projectId: resource.projectId })
                  }}
                  onMouseEnter={() => setIsProjectChipHovered(true)}
                  onMouseLeave={() => setIsProjectChipHovered(false)}
                  style={{
                    backgroundColor: isProjectChipHovered ? `${projectIndicator.color}33` : `${projectIndicator.color}1A`,
                    border: `1px solid ${projectIndicator.color}50`,
                    borderRadius: 'var(--border-radius-sm)',
                    transition: 'background-color 100ms ease',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: projectIndicator.color }}
                  />
                  <span className="text-micro max-w-[90px] truncate" style={{ color: `color-mix(in srgb, ${projectIndicator.color} var(--chip-text-mix, 30%), var(--clr-text-primary))` }}>
                    {projectIndicator.name}
                  </span>
                </div>
              </div>
            )}

            {/* Tags — hidden for unassigned, shown for all other types */}
            {!showButtons && !isUnassigned && !hideTags && resource.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5">
                {[
                  ...resource.tags.filter((t) => activeTagIds.includes(t.id)),
                  ...resource.tags.filter((t) => !activeTagIds.includes(t.id)),
                ].map((t) => {
                  const isActive = activeTagIds.includes(t.id)
                  return (
                    <button
                      key={t.id}
                      onClick={(e) => { e.stopPropagation(); onTagClick?.(t.id) }}
                      className="text-micro px-1.5 py-0.5 transition-none"
                      style={isActive ? {
                        // solid fill + white text can't reach 7:1 on mid-tone type
                        // colors; active = stronger tint + solid border instead
                        color: 'var(--clr-text-primary)',
                        border: `1px solid ${typeColor}`,
                        backgroundColor: `color-mix(in srgb, ${typeColor} var(--chip-active-tint, 30%), transparent)`,
                        borderRadius: 'var(--border-radius-sm)',
                      } : {
                        color: `color-mix(in srgb, ${typeColor} var(--chip-text-mix, 30%), var(--clr-text-primary))`,
                        border: `1px solid ${typeColor}40`,
                        backgroundColor: `${typeColor}14`,
                        borderRadius: 'var(--border-radius-sm)',
                      }}
                    >
                      #<Highlight text={t.name} terms={activeTerms} markStyle={markStyle} />
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Right side: star icon (not shown in search mode with project indicator) */}
          {!isUnassigned && !projectIndicator && (
            <div className="flex-shrink-0 flex items-center justify-center pt-0.5" style={{ width: 20 }}>
              {isHovered ? (
                <button
                  onClick={handleToggleFavourite}
                  title={resource.isFavourite ? 'Remove from favourites' : 'Add to favourites'}
                  className="p-0.5 rounded hover:bg-white/10 transition-none"
                >
                  <StarIcon size={11} filled={resource.isFavourite} color={resource.isFavourite ? typeColor : 'var(--clr-text-dim)'} />
                </button>
              ) : resource.isFavourite ? (
                <StarIcon size={11} filled color={typeColor} />
              ) : null}
            </div>
          )}
        </div>

        {/* Link-drop target overlay when cross-type resource is dragged over */}
        {isLinkDragOver && (
          <div
            className="absolute inset-0 pointer-events-none flex items-center justify-end pr-2"
            style={{ borderRadius: 'var(--border-radius-md)' }}
          >
            <span className="text-micro font-medium" style={{ color: `color-mix(in srgb, ${typeColor} var(--chip-text-mix, 30%), var(--clr-text-primary))` }}>+ Link</span>
          </div>
        )}

        {/* Dashed drop-target overlay for cards with linked_files field during project drag */}
        {hasLinkedFilesField && isProjectDragging && (
          <div
            className="absolute inset-0 pointer-events-none border-2 border-dashed flex flex-col items-center justify-center gap-1"
            style={{
              borderColor: isNoteDropTarget ? typeColor : `${typeColor}50`,
              backgroundColor: isNoteDropTarget ? `${typeColor}1E` : 'transparent',
              boxShadow: isNoteDropTarget ? `0 4px 16px ${typeColor}40` : 'none',
              transition: 'border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease',
              borderRadius: 'var(--border-radius-md)',
            }}
          >
            {isNoteDropTarget && (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={typeColor} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
                <span className="text-micro" style={{ color: `color-mix(in srgb, ${typeColor} var(--chip-text-mix, 30%), var(--clr-text-primary))` }}>Drop to link files</span>
              </>
            )}
          </div>
        )}
      </div>

      {confirmRemove && (
        <ConfirmDialog
          title="Remove resource"
          message="Remove this resource? This cannot be undone."
          confirmLabel="Remove"
          onConfirm={handleRemove}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </>
  )
}
