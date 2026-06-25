export const RESOURCE_TYPE_COLORS: Record<string, string> = {
  file: '#378ADD',
  link: '#1D9E75',
  credential: '#EF9F27',
  note: '#7F77DD',
  unassigned: '#888780',
}

export function getTypeColor(typeId: string, dynamicMap?: Record<string, string>): string {
  return dynamicMap?.[typeId] ?? RESOURCE_TYPE_COLORS[typeId] ?? '#6b7280'
}
