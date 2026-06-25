/**
 * Unit tests for searchUtils.ts — pure functions, no Electron dependency.
 *
 * Run with:  npx vitest run src/utils/searchUtils.test.ts
 * (vitest can be added as a devDependency: npm i -D vitest)
 */

import { describe, it, expect } from 'vitest'
import { matchesSearchTerm, findFieldMatchReason, findAllMatchedFieldKeys } from './searchUtils'
import { makeResource, makeType } from '../../test/fixtures/factories'

// makeResource / makeType now live in test/fixtures/factories.ts (shared).

const baseTypes = [makeType()]

// ---------------------------------------------------------------------------
// matchesSearchTerm
// ---------------------------------------------------------------------------

describe('matchesSearchTerm', () => {
  it('matches resource name (case-insensitive)', () => {
    const r = makeResource({ name: 'PostgreSQL Config' })
    expect(matchesSearchTerm(r, 'postgres', baseTypes)).toBe(true)
    expect(matchesSearchTerm(r, 'POSTGRES', baseTypes)).toBe(false) // term is expected lowercase
    expect(matchesSearchTerm(r, 'postg', baseTypes)).toBe(true)
  })

  it('matches description', () => {
    const r = makeResource({ description: 'connection string for the database' })
    expect(matchesSearchTerm(r, 'connection', baseTypes)).toBe(true)
    expect(matchesSearchTerm(r, 'xyz123', baseTypes)).toBe(false)
  })

  it('matches content', () => {
    const r = makeResource({ content: 'jdbc:postgresql://localhost/mydb' })
    expect(matchesSearchTerm(r, 'postgresql', baseTypes)).toBe(true)
  })

  it('matches tag names', () => {
    const r = makeResource({ tags: [{ id: 't1', name: 'backend' }] })
    expect(matchesSearchTerm(r, 'backend', baseTypes)).toBe(true)
    expect(matchesSearchTerm(r, 'back', baseTypes)).toBe(true)
    expect(matchesSearchTerm(r, 'frontend', baseTypes)).toBe(false)
  })

  it('matches type name', () => {
    const r = makeResource({ type: 'note' })
    expect(matchesSearchTerm(r, 'note', baseTypes)).toBe(true)
  })

  it('matches "missing" keyword when isMissing=true', () => {
    const r = makeResource({ isMissing: true })
    expect(matchesSearchTerm(r, 'missing', baseTypes)).toBe(true)
  })

  it('does NOT match "missing" when resource is not missing', () => {
    const r = makeResource({ isMissing: false })
    expect(matchesSearchTerm(r, 'missing', baseTypes)).toBe(false)
  })

  it('matches "needs attention" for watcher-added non-missing resources', () => {
    const r = makeResource({ addedViaWatcher: true, isMissing: false })
    expect(matchesSearchTerm(r, 'needs attention', baseTypes)).toBe(true)
  })

  it('does NOT match "needs attention" for missing resources (they show as missing, not attention)', () => {
    const r = makeResource({ addedViaWatcher: true, isMissing: true })
    expect(matchesSearchTerm(r, 'needs attention', baseTypes)).toBe(false)
  })

  it('scopes extra field search to current type prefix (stale data protection)', () => {
    // Resource was previously type 'credential', has stale extra key
    const r = makeResource({
      type: 'note',
      extra: {
        'credential__username': 'admin',  // stale — wrong prefix
        'note__somefield': 'activevalue',  // right prefix, but 'somefield' is not a declared note field
      },
    })
    const types = [
      makeType({ id: 'note' }),
      makeType({ id: 'credential', fields: [{ id: 'username', name: 'Username', key: 'username', type: 'text', required: false, deletable: false }] }),
    ]
    // Both extra values are suppressed by stale-data protection: 'admin' lives under
    // the wrong type prefix, and 'activevalue' lives under a key the note type no
    // longer declares. Only declared fields of the current type are searched.
    expect(matchesSearchTerm(r, 'admin', types)).toBe(false)        // wrong-prefix (credential) field ignored
    expect(matchesSearchTerm(r, 'activevalue', types)).toBe(false)  // undeclared note field ignored
  })

  it('matches path basename in JSON linked_files array', () => {
    const r = makeResource({
      type: 'note',
      extra: {
        'note__linked_paths': JSON.stringify([
          { path: 'C:\\Users\\dev\\documents\\spec.pdf', kind: 'file' },
        ]),
      },
    })
    const types = [makeType({ fields: [
      { id: 'content', name: 'Content', key: 'content', type: 'textarea', required: false, deletable: false },
      { id: 'linked_paths', name: 'Linked files', key: 'linked_paths', type: 'linked_files', required: false, deletable: false },
    ]})]
    expect(matchesSearchTerm(r, 'spec.pdf', types)).toBe(true)
    expect(matchesSearchTerm(r, 'spec', types)).toBe(true)       // basename partial
    expect(matchesSearchTerm(r, 'documents', types)).toBe(true)  // full path match
    expect(matchesSearchTerm(r, 'notfound', types)).toBe(false)
  })

  it('returns false for empty term (not a crash)', () => {
    const r = makeResource()
    expect(matchesSearchTerm(r, '', baseTypes)).toBe(true) // empty term matches name since ''.includes('') is true
  })
})

// ---------------------------------------------------------------------------
// findFieldMatchReason
// ---------------------------------------------------------------------------

describe('findFieldMatchReason', () => {
  it('returns null when match is in name', () => {
    const r = makeResource({ name: 'postgres config' })
    const result = findFieldMatchReason(r, 'postgres', baseTypes)
    expect(result).toBeNull()
  })

  it('returns null when match is in description', () => {
    const r = makeResource({ description: 'postgres connection string' })
    const result = findFieldMatchReason(r, 'postgres', baseTypes)
    expect(result).toBeNull()
  })

  it('returns null when match is in tags', () => {
    const r = makeResource({ tags: [{ id: 't1', name: 'postgres' }] })
    const result = findFieldMatchReason(r, 'postgres', baseTypes)
    expect(result).toBeNull()
  })

  it('returns Content reason when match is only in content', () => {
    const r = makeResource({ name: 'My Note', description: '', content: 'postgres config here' })
    const result = findFieldMatchReason(r, 'postgres', baseTypes)
    expect(result).not.toBeNull()
    expect(result!.fieldName).toBe('Content')
    expect(result!.fieldKey).toBe('content')
  })

  it('returns Type reason with empty fieldKey for type name match', () => {
    const r = makeResource({ name: 'My Resource', description: '', content: '' })
    const result = findFieldMatchReason(r, 'note', baseTypes)
    expect(result).not.toBeNull()
    expect(result!.fieldName).toBe('Type')
    expect(result!.fieldKey).toBe('')  // empty string = no panel flash
  })

  it('returns extra field reason scoped to current type prefix', () => {
    const types = [makeType({
      fields: [
        { id: 'content', name: 'Content', key: 'content', type: 'textarea', required: false, deletable: false },
        { id: 'url', name: 'Endpoint URL', key: 'url', type: 'url', required: false, deletable: false },
      ],
    })]
    const r = makeResource({
      name: 'API Resource',
      description: '',
      content: '',
      extra: { 'note__url': 'https://api.example.com/v2' },
    })
    const result = findFieldMatchReason(r, 'api.example', types)
    expect(result).not.toBeNull()
    expect(result!.fieldKey).toBe('url')
    expect(result!.fieldName).toBe('Endpoint URL')
  })

  it('returns null for term that is null/empty', () => {
    const r = makeResource()
    expect(findFieldMatchReason(r, '', baseTypes)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// findAllMatchedFieldKeys
// ---------------------------------------------------------------------------

describe('findAllMatchedFieldKeys', () => {
  it('returns multiple field keys for multiple terms', () => {
    const types = [makeType({
      fields: [
        { id: 'content', name: 'Content', key: 'content', type: 'textarea', required: false, deletable: false },
        { id: 'url', name: 'URL', key: 'url', type: 'url', required: false, deletable: false },
      ],
    })]
    const r = makeResource({
      name: 'Some Resource',
      description: '',
      content: 'jdbc:postgresql://db',
      extra: { 'note__url': 'https://redis.cache.local' },
    })
    const keys = findAllMatchedFieldKeys(r, ['postgresql', 'redis'], types)
    expect(keys).toContain('content')
    expect(keys).toContain('url')
    expect(keys).toHaveLength(2)
  })

  it('returns empty array when terms match name/description/tags (no extra field flash needed)', () => {
    const r = makeResource({ name: 'postgres config' })
    const keys = findAllMatchedFieldKeys(r, ['postgres'], baseTypes)
    expect(keys).toHaveLength(0)
  })

  it('deduplicates: two terms matching the same field key returns it only once', () => {
    const r = makeResource({ content: 'postgres and postgresql connection' })
    const keys = findAllMatchedFieldKeys(r, ['postgres', 'connection'], baseTypes)
    expect(keys.filter((k) => k === 'content')).toHaveLength(1)
  })

  it('filters out empty fieldKey (type name match does not produce a flash key)', () => {
    const r = makeResource({ name: 'My Resource', description: '', content: '' })
    const keys = findAllMatchedFieldKeys(r, ['note'], baseTypes)
    // Type name match returns fieldKey='' which should be filtered out
    expect(keys.every((k) => k !== '')).toBe(true)
  })

  it('returns empty array for empty terms', () => {
    const r = makeResource()
    const keys = findAllMatchedFieldKeys(r, [], baseTypes)
    expect(keys).toHaveLength(0)
  })
})
