import React from 'react'
import { useUIStore } from '../../store/uiStore'
import { useResourceStore } from '../../store/resourceStore'
import { TagInput } from '../common/TagInput'
import { api } from '../../utils/ipc'

export function MultiSelectTagPanel() {
  const activeMultiSelectIds = useUIStore((s) => s.activeMultiSelectIds)
  const setActiveMultiSelectIds = useUIStore((s) => s.setActiveMultiSelectIds)
  const resourcesByProject = useResourceStore((s) => s.resourcesByProject)

  const selectedResources = Object.values(resourcesByProject)
    .flat()
    .filter((r) => activeMultiSelectIds.includes(r.id))

  // Tags shared by ALL selected resources
  const commonTagNames: string[] = (() => {
    if (selectedResources.length === 0) return []
    const tagSets = selectedResources.map((r) => new Set(r.tags.map((t) => t.name)))
    return [...tagSets[0]].filter((name) => tagSets.every((s) => s.has(name)))
  })()

  async function handleTagsChange(newTags: string[]) {
    const added = newTags.filter((t) => !commonTagNames.includes(t))
    const removed = commonTagNames.filter((t) => !newTags.includes(t))
    if (added.length === 0 && removed.length === 0) return

    // The resource-updated data events patch the store with the new tags
    await Promise.all(
      selectedResources.map(async (resource) => {
        const current = resource.tags.map((t) => t.name)
        let updated = [...current]
        for (const tag of removed) updated = updated.filter((t) => t !== tag)
        for (const tag of added) { if (!updated.includes(tag)) updated.push(tag) }
        await api.setResourceTags(resource.id, updated)
      }),
    )
  }

  return (
    <div className="h-full flex flex-col bg-gray-900 border-l border-gray-700 overflow-hidden">
      <div
        className="flex-shrink-0 px-4 py-3 border-b border-gray-700 flex items-center justify-between"
        style={{ borderTop: '3px solid var(--clr-border-faint)' }}
      >
        <span className="text-sm font-semibold text-gray-200">
          {activeMultiSelectIds.length} selected
        </span>
        <button
          onClick={() => setActiveMultiSelectIds([])}
          className="text-xs text-gray-500 hover:text-gray-300 border border-gray-700 hover:border-gray-500 px-2 py-0.5"
          style={{ borderRadius: 'var(--border-radius-sm)' }}
        >
          Clear
        </button>
      </div>

      <div className="flex-1 overflow-y-auto [scrollbar-gutter:stable] px-4 py-4">
        <label className="block text-xs text-gray-500 mb-1.5 uppercase tracking-wide">
          Tags
        </label>
        <TagInput value={commonTagNames} onChange={handleTagsChange} />
        {selectedResources.length > 1 && (
          <p className="text-micro text-gray-400 mt-2">
            {commonTagNames.length > 0
              ? 'Showing tags shared by all selected resources. Adding or removing a tag applies to all.'
              : 'Type a tag to add it to all selected resources.'}
          </p>
        )}
      </div>
    </div>
  )
}
