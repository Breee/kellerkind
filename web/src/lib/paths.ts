import type { LocationRow } from '@/replica/types'

// Paths are computed from the tree, never stored (KK-DM-03, F07-05).
export function locationPath(id: string | null, locations: LocationRow[]): string[] {
  const parts: string[] = []
  let cursor = id
  const seen = new Set<string>()
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    const row = locations.find((location) => location.id === cursor && !location.deleted_at)
    if (!row) break
    parts.unshift(row.name)
    cursor = row.parent_id
  }
  return parts
}
