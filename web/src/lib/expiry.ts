import type { ItemRow } from '@/replica/types'

export type ExpiryLevel = 'expired' | 'warning' | 'none'

// Expiry is a calendar date, never a timestamp (F12 edge cases). Both sides of
// the comparison are built from local Y/M/D parts, then compared as UTC day
// numbers so DST shifts cannot move a day. A user in UTC+14 and one in UTC−10
// see the same status for the same YYYY-MM-DD string.
function dayNumber(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  if (!year || !month || !day) return NaN
  return Date.UTC(year, month - 1, day) / 86_400_000
}

export function todayNumber(now: Date = new Date()): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000
}

export function daysUntil(expiry: string | null, now: Date = new Date()): number | null {
  if (!expiry || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return null
  const days = dayNumber(expiry) - todayNumber(now)
  return Number.isFinite(days) ? days : null
}

export function expiryLevel(expiry: string | null, now: Date = new Date()): ExpiryLevel {
  const days = daysUntil(expiry, now)
  if (days === null) return 'none'
  if (days < 0) return 'expired'
  if (days <= 7) return 'warning'
  return 'none'
}

export interface ExpiryEntry {
  item: ItemRow
  days: number
  level: Exclude<ExpiryLevel, 'none'>
}

export function groupExpiry(items: ItemRow[], now: Date = new Date()) {
  const entries: ExpiryEntry[] = []
  for (const item of items) {
    const days = daysUntil(item.expiry, now)
    if (days === null || days > 7) continue
    entries.push({ item, days, level: days < 0 ? 'expired' : 'warning' })
  }
  entries.sort((a, b) => a.item.expiry!.localeCompare(b.item.expiry!) || a.item.name.localeCompare(b.item.name))
  return {
    expired: entries.filter((entry) => entry.level === 'expired'),
    soon: entries.filter((entry) => entry.level === 'warning'),
    count: entries.length,
  }
}

export function formatExpiry(expiry: string, locale: 'de' | 'en'): string {
  const [year, month, day] = expiry.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(locale === 'de' ? 'de-DE' : 'en-GB', {
    day: '2-digit', month: 'short',
  })
}
