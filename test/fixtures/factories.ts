import type { Resource, ResourceTypeDefinition } from '../../src/types'

// Renderer-side data factories, lifted verbatim from src/utils/searchUtils.test.ts
// so any test can build a Resource / ResourceTypeDefinition without re-declaring
// the full shape.

export function makeResource(overrides: Partial<Resource> = {}): Resource {
  return {
    id: 'r1',
    projectId: 'p1',
    type: 'note',
    name: 'Test Note',
    description: 'A description',
    content: 'Some content here',
    extra: {},
    isMissing: false,
    isFavourite: false,
    isPinned: false,
    addedViaWatcher: false,
    fileId: '',
    fileSize: null,
    fileCreatedAt: null,
    fileModifiedAt: null,
    internalFilepath: '',
    internalInodeNumber: '',
    createdAt: 1000,
    updatedAt: 1000,
    lastAccessedAt: null,
    tags: [],
    ...overrides,
  }
}

export function makeType(overrides: Partial<ResourceTypeDefinition> = {}): ResourceTypeDefinition {
  return {
    id: 'note',
    name: 'Note',
    abbreviation: 'NOTE',
    color: '#7F77DD',
    description: '',
    isBuiltin: true,
    sortOrder: 3,
    fields: [{ id: 'content', name: 'Content', key: 'content', type: 'textarea', required: false, deletable: false }],
    copyFieldKey: 'content',
    openFieldKey: null,
    autoTags: [],
    ...overrides,
  }
}
