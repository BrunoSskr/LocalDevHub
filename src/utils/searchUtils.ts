import type { Resource, ResourceTypeDefinition } from '../types'

export interface FieldMatchReason {
  fieldName: string  // human-readable label shown in the card's "Matched in" line
  fieldKey: string   // key used to identify the section in MetadataPanel (empty for 'type' matches)
  excerpt: string
}

function makeExcerpt(text: string, matchIdx: number, maxLen = 60): string {
  if (text.length <= maxLen) return text
  const half = Math.floor(maxLen / 2)
  const start = Math.max(0, Math.min(matchIdx - half, text.length - maxLen))
  const slice = text.slice(start, start + maxLen)
  return (start > 0 ? '…' : '') + slice + (start + maxLen < text.length ? '…' : '')
}

/**
 * Returns the first field (not name/description/tags) that matched `term` in `resource`,
 * or null if the match was only in name, description, or tags.
 *
 * fieldKey is the key used to locate the field section in MetadataPanel.
 * For type-name matches, fieldKey is '' (empty) — card flash applies instead.
 */
export function findFieldMatchReason(
  r: Resource,
  term: string,
  typesList: ResourceTypeDefinition[],
): FieldMatchReason | null {
  if (!term) return null
  if (r.name.toLowerCase().includes(term)) return null
  if ((r.description ?? '').toLowerCase().includes(term)) return null
  if (r.tags.some((t) => t.name.toLowerCase().includes(term))) return null

  const contentLower = (r.content ?? '').toLowerCase()
  const contentIdx = contentLower.indexOf(term)
  if (contentIdx !== -1) {
    return { fieldName: 'Content', fieldKey: 'content', excerpt: makeExcerpt(r.content!, contentIdx) }
  }

  const typeDef = typesList.find((t) => t.id === r.type)
  const typeName = typeDef?.name ?? r.type
  if (typeName.toLowerCase().includes(term)) {
    // Type name match: show the "Matched in" line but no panel field flash (fieldKey: '')
    return { fieldName: 'Type', fieldKey: '', excerpt: makeExcerpt(typeName, typeName.toLowerCase().indexOf(term)) }
  }
  const typeAbbr = (typeDef?.abbreviation ?? '').toLowerCase()
  if (typeAbbr && typeAbbr.includes(term)) {
    return { fieldName: 'Type', fieldKey: '', excerpt: typeDef!.abbreviation }
  }

  const typePrefix = r.type + '__'
  for (const [key, val] of Object.entries(r.extra ?? {})) {
    if (!key.startsWith(typePrefix) || !val) continue
    const strippedKey = key.slice(typePrefix.length)
    const fieldDef = typeDef?.fields.find((f) => f.key === strippedKey)
    if (!fieldDef) continue  // field was deleted from the type definition
    const fieldName = fieldDef.name

    if (val.startsWith('[')) {
      try {
        const arr = JSON.parse(val) as Array<{ path?: string } | string>
        if (Array.isArray(arr)) {
          for (const entry of arr) {
            const path = typeof entry === 'string' ? entry : (entry.path ?? '')
            const basename = path.split(/[/\\]/).pop() ?? ''
            const basenameIdx = basename.toLowerCase().indexOf(term)
            if (basenameIdx !== -1) {
              return { fieldName, fieldKey: strippedKey, excerpt: makeExcerpt(basename, basenameIdx) }
            }
            const pathIdx = path.toLowerCase().indexOf(term)
            if (pathIdx !== -1) {
              return { fieldName, fieldKey: strippedKey, excerpt: makeExcerpt(path, pathIdx) }
            }
          }
          continue
        }
      } catch { /* fall through to plain string match */ }
    }
    const valIdx = val.toLowerCase().indexOf(term)
    if (valIdx !== -1) {
      return { fieldName, fieldKey: strippedKey, excerpt: makeExcerpt(val, valIdx) }
    }
  }

  return null
}

/**
 * Returns all unique field keys (excluding empty-string keys from type-name matches)
 * that matched any of `terms` in `resource`.  Used to determine which metadata panel
 * sections to flash when the resource is clicked from search results.
 */
export function findAllMatchedFieldKeys(
  r: Resource,
  terms: string[],
  typesList: ResourceTypeDefinition[],
): string[] {
  const keys = new Set<string>()
  for (const term of terms) {
    const reason = findFieldMatchReason(r, term, typesList)
    if (reason && reason.fieldKey) keys.add(reason.fieldKey)
  }
  return [...keys]
}

/**
 * Returns true if `term` (lowercase) matches any searchable field of `resource`.
 *
 * Extra fields are scoped to the resource's current type: only keys starting with
 * `<resource.type>__` are checked, preventing stale data from previous type
 * assignments from polluting results. JSON-array values (e.g. linked_paths) are
 * parsed and matched by path and basename.
 */
export function matchesSearchTerm(
  r: Resource,
  term: string,
  typesList: ResourceTypeDefinition[],
): boolean {
  if (r.name.toLowerCase().includes(term)) return true
  if ((r.description ?? '').toLowerCase().includes(term)) return true
  if (r.tags.some((t) => t.name.toLowerCase().includes(term))) return true
  if ((r.content ?? '').toLowerCase().includes(term)) return true

  const typeDef = typesList.find((t) => t.id === r.type)
  if ((typeDef?.name ?? r.type).toLowerCase().includes(term)) return true
  if ((typeDef?.abbreviation ?? '').toLowerCase().includes(term)) return true

  if (r.isMissing && 'missing'.includes(term)) return true
  if (r.addedViaWatcher && !r.isMissing && 'needs attention'.includes(term)) return true

  const typePrefix = r.type + '__'
  for (const [key, val] of Object.entries(r.extra ?? {})) {
    if (!key.startsWith(typePrefix) || !val) continue
    const strippedKey = key.slice(typePrefix.length)
    if (!typeDef?.fields.find((f) => f.key === strippedKey)) continue  // field deleted from type
    if (val.startsWith('[')) {
      try {
        const arr = JSON.parse(val) as Array<{ path?: string } | string>
        if (Array.isArray(arr)) {
          for (const entry of arr) {
            const path = typeof entry === 'string' ? entry : (entry.path ?? '')
            const basename = path.split(/[/\\]/).pop() ?? ''
            if (basename.toLowerCase().includes(term) || path.toLowerCase().includes(term)) {
              return true
            }
          }
          continue
        }
      } catch { /* not a JSON array — fall through to plain string match */ }
    }
    if (val.toLowerCase().includes(term)) return true
  }

  return false
}
