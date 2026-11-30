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

/** The label a box carries now: the live code, else its retired one. */
export function boxCode<T extends { box_id: string | null; retired_at: string | null; deleted_at: string | null }>(codes: T[], boxId: string): T | undefined {
  const own = codes.filter((row) => row.box_id === boxId && !row.deleted_at)
  return own.find((row) => !row.retired_at) ?? own[0]
}
