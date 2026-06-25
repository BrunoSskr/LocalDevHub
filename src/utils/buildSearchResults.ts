import { matchesSearchTerm, findFieldMatchReason } from './searchUtils'
import type { FieldMatchReason } from './searchUtils'
import type { GroupRecord, Project, Resource, TagCategory, ResourceTypeDefinition } from '../types'
import { RESOURCE_TYPE_COLORS } from './resourceTypeColors'
import { DEFAULT_TYPE_COLOR } from './colors'

export interface SearchResultGroup {
  kind: 'group'
  id: string
  name: string
  tags: string[]
  projectCount: number
  score: number
}

export interface SearchResultProject {
  kind: 'project'
  id: string
  name: string
  color: string
  groupName: string
  projectTags: string[]
  description: string
  score: number
}

export interface SearchResultResource {
  kind: 'resource'
  id: string
  name: string
  type: string
  typeName: string
  typeAbbreviation: string
  typeColor: string
  projectId: string
  projectName: string
  projectColor: string
  groupName: string
  tags: string[]
  lastAccessedAt: number | null
  matchedField: FieldMatchReason | null
  internalFilepath: string
  description: string
  contentUrl: string
  score: number
}

export interface SearchResultTagCategory {
  kind: 'tag-category'
  id: string
  name: string
  score: number
}

export type SearchResult =
  | SearchResultGroup
  | SearchResultProject
  | SearchResultResource
  | SearchResultTagCategory

export interface SearchData {
  groups: GroupRecord[]
  projects: Project[]
  resources: Resource[]
  tagCategories: TagCategory[]
  types: ResourceTypeDefinition[]
}

// +15 < 24h, +8 < 7d, +3 < 30d recency bonus added on top of name-match score
function computeRecencyBonus(lastAccessedAt: number | null, now: number): number {
  if (lastAccessedAt === null) return 0
  const age = now - lastAccessedAt
  if (age < 86_400_000) return 15
  if (age < 604_800_000) return 8
  if (age < 2_592_000_000) return 3
  return 0
}

// Returns the first URL found on a resource: openFieldKey URL field → content → any url-type field
export function extractContentUrl(r: Resource, typeDef?: ResourceTypeDefinition): string {
  if (typeDef?.openFieldKey) {
    const val = r.extra[`${r.type}__${typeDef.openFieldKey}`]
    if (val && /^https?:\/\//.test(val.trim())) return val.trim()
  }
  if (/^https?:\/\//.test((r.content ?? '').trim())) return r.content.trim()
  if (typeDef) {
    const pfx = `${r.type}__`
    for (const f of typeDef.fields) {
      if (f.type === 'url') {
        const val = r.extra[pfx + f.key]
        if (val && /^https?:\/\//.test(val.trim())) return val.trim()
      }
    }
  }
  return ''
}

// All resources as search results scored by recency — used for filter-only queries
export function buildAllResourceResults(data: SearchData): SearchResultResource[] {
  const now = Date.now()
  const projectMap = new Map(data.projects.map((p) => [p.id, p]))
  return data.resources
    .map<SearchResultResource>((r) => {
      const typeDef = data.types.find((t) => t.id === r.type)
      const typeColor = typeDef?.color ?? RESOURCE_TYPE_COLORS[r.type] ?? DEFAULT_TYPE_COLOR
      const project = projectMap.get(r.projectId)
      return {
        kind: 'resource',
        id: r.id,
        name: r.name,
        type: r.type,
        typeName: typeDef?.name ?? r.type,
        typeAbbreviation: typeDef?.abbreviation ?? r.type.toUpperCase().slice(0, 3),
        typeColor,
        projectId: r.projectId,
        projectName: project?.name ?? '',
        projectColor: project?.color ?? typeColor,
        groupName: project?.groupName ?? '',
        tags: r.tags.map((t) => t.name),
        lastAccessedAt: r.lastAccessedAt,
        matchedField: null,
        internalFilepath: r.internalFilepath,
        description: r.description,
        contentUrl: extractContentUrl(r, typeDef),
        score: computeRecencyBonus(r.lastAccessedAt, now),
      }
    })
    .sort((a, b) => b.score - a.score)
}

// Score a name against the full query and individual terms.
// Tiers: exact(100) > prefix(80) > substring(40) > all-words-in-name(30) > tag/field-only(20)
function scoreName(nameLower: string, combinedQuery: string, terms: string[]): number {
  if (nameLower === combinedQuery) return 100
  if (nameLower.startsWith(combinedQuery)) return 80
  if (nameLower.includes(combinedQuery)) return 40
  if (terms.every((t) => nameLower.includes(t))) return 30
  return 20
}

export function buildSearchResults(query: string, data: SearchData): SearchResult[] {
  const combined = query.trim().toLowerCase()
  if (!combined) return []
  const terms = combined.split(/\s+/).filter(Boolean)
  const now = Date.now()

  const results: SearchResult[] = []

  // ── Groups ────────────────────────────────────────────────────────────────
  const projectsByGroup = new Map<string, number>()
  for (const p of data.projects) {
    const key = p.groupName
    projectsByGroup.set(key, (projectsByGroup.get(key) ?? 0) + 1)
  }

  for (const g of data.groups) {
    const nameLower = g.name.toLowerCase()
    const nameMatchesAll = terms.every((t) => nameLower.includes(t))
    const tagMatchesAll = terms.every((t) => g.tags.some((tag) => tag.toLowerCase().includes(t)))
    if (!nameMatchesAll && !tagMatchesAll) continue

    const nameMatchesCombined = terms.every((t) => nameLower.includes(t))
    const score = nameMatchesCombined
      ? scoreName(nameLower, combined, terms)
      : 20

    results.push({
      kind: 'group',
      id: g.id,
      name: g.name,
      tags: g.tags,
      projectCount: projectsByGroup.get(g.name) ?? 0,
      score,
    })
  }

  // ── Projects ──────────────────────────────────────────────────────────────
  for (const p of data.projects) {
    const nameLower = p.name.toLowerCase()
    const nameMatchesAll = terms.every((t) => nameLower.includes(t))
    const tagMatchesAll = terms.every((t) => p.projectTags.some((tag) => tag.toLowerCase().includes(t)))
    const groupMatchesAll = terms.every((t) => p.groupName.toLowerCase().includes(t))
    if (!nameMatchesAll && !tagMatchesAll && !groupMatchesAll) continue

    const score = nameMatchesAll ? scoreName(nameLower, combined, terms) : 20
    results.push({
      kind: 'project',
      id: p.id,
      name: p.name,
      color: p.color,
      groupName: p.groupName,
      projectTags: p.projectTags,
      description: p.description,
      score,
    })
  }

  // ── Resources ─────────────────────────────────────────────────────────────
  const projectMap = new Map(data.projects.map((p) => [p.id, p]))

  for (const r of data.resources) {
    if (!terms.every((t) => matchesSearchTerm(r, t, data.types))) continue

    const nameLower = r.name.toLowerCase()
    const nameMatchesAll = terms.every((t) => nameLower.includes(t))
    const baseScore = nameMatchesAll ? scoreName(nameLower, combined, terms) : 20
    const score = baseScore + computeRecencyBonus(r.lastAccessedAt, now)

    const typeDef = data.types.find((t) => t.id === r.type)
    const typeColor = typeDef?.color ?? RESOURCE_TYPE_COLORS[r.type] ?? DEFAULT_TYPE_COLOR
    const project = projectMap.get(r.projectId)

    let matchedField: FieldMatchReason | null = null
    for (const term of terms) {
      const reason = findFieldMatchReason(r, term, data.types)
      if (reason) { matchedField = reason; break }
    }

    results.push({
      kind: 'resource',
      id: r.id,
      name: r.name,
      type: r.type,
      typeName: typeDef?.name ?? r.type,
      typeAbbreviation: typeDef?.abbreviation ?? r.type.toUpperCase().slice(0, 3),
      typeColor,
      projectId: r.projectId,
      projectName: project?.name ?? '',
      projectColor: project?.color ?? typeColor,
      groupName: project?.groupName ?? '',
      tags: r.tags.map((t) => t.name),
      lastAccessedAt: r.lastAccessedAt,
      matchedField,
      internalFilepath: r.internalFilepath,
      description: r.description,
      contentUrl: extractContentUrl(r, typeDef),
      score,
    })
  }

  // ── Tag Categories ────────────────────────────────────────────────────────
  for (const c of data.tagCategories) {
    if (!terms.every((t) => c.name.toLowerCase().includes(t))) continue
    results.push({
      kind: 'tag-category',
      id: c.id,
      name: c.name,
      score: scoreName(c.name.toLowerCase(), combined, terms),
    })
  }

  results.sort((a, b) => b.score - a.score)
  return results
}
