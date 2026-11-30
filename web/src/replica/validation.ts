// Client-side validation mirrors internal/inventory/sync.go. It never replaces
// server validation: conflicts still arrive through the push response.
import { getLocale, type MessageKey } from '@/lib/i18n'
import { CODE_WORDS } from './words'
import type { BoxRow, ItemRow, LocationRow, SectionRow } from './types'

const ULID_RE = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/
const COLOR_RE = /^#[0-9a-fA-F]{6}$/
const KINDS = ['site', 'room', 'furniture', 'stack', 'position']
export const UNITS = ['pcs', 'g', 'kg', 'ml', 'l', 'pack']
export const LIMITS = { section: 50, location: 500, box: 10000, item: 100000, pending: 10000 }

export function isUlid(value: string | null | undefined): boolean {
  return !!value && ULID_RE.test(value)
}

const CODE_RE = /^[A-Z0-9]+(-[A-Z0-9]+)*$/

// 3–32 characters A–Z and 0–9 in groups joined by single hyphens (ADR 0015).
export function isValidCode(value: string): boolean {
  const code = value.toUpperCase()
  return code.length >= 3 && code.length <= 32 && CODE_RE.test(code)
}

// Turns what a person types ("Winter Jacken", "müsli") into code form.
export function normalizeCode(value: string): string {
  return value.trim().toUpperCase()
    .replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/gi, 'SS')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

// Memorable code: two words and three digits, e.g. IGEL-BIRNE-427.
export function generateCode(locale: string = getLocale()): string {
  const words = CODE_WORDS[locale === 'de' ? 'de' : 'en']
  const pick = (n: number) => {
    const limit = Math.floor(0x100000000 / n) * n
    const buffer = new Uint32Array(1)
    do crypto.getRandomValues(buffer); while (buffer[0] >= limit)
    return buffer[0] % n
  }
  return `${words[pick(words.length)]}-${words[pick(words.length)]}-${pick(900) + 100}`
}

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function nameCheck(name: string): MessageKey | null {
  const length = [...name.trim()].length
  if (length < 1) return 'validation.required'
  if (length > 40) return 'validation.nameTooLong'
  return null
}

export function validateSection(
  input: { name: string; color: string; icon: string },
  sections: SectionRow[],
  id: string,
): MessageKey | null {
  const error = nameCheck(input.name)
  if (error) return error
  if (input.color && !COLOR_RE.test(input.color)) return 'validation.color'
  if (input.icon.length > 64) return 'validation.icon'
  const name = input.name.trim().toLowerCase()
  if (sections.some((s) => !s.deleted_at && s.id !== id && s.name.toLowerCase() === name)) {
    return 'validation.nameTaken'
  }
  if (sections.filter((s) => !s.deleted_at).length >= LIMITS.section && !sections.some((s) => s.id === id)) {
    return 'validation.limitSections'
  }
  return null
}

export function locationDepth(location: LocationRow, all: LocationRow[]): number {
  let depth = 1
  let parent = location.parent_id
  const seen = new Set([location.id])
  while (parent) {
    if (seen.has(parent)) return Infinity
    seen.add(parent)
    const next = all.find((row) => row.id === parent && !row.deleted_at)
    if (!next) return Infinity
    parent = next.parent_id
    depth++
  }
  return depth
}

export function validateLocation(
  input: { id: string; name: string; parent_id: string | null; kind: string },
  all: LocationRow[],
  boxes: BoxRow[],
): MessageKey | null {
  const error = nameCheck(input.name)
  if (error) return error
  if (!KINDS.includes(input.kind)) return 'validation.kind'
  if (input.kind === 'stack' && all.some((row) => !row.deleted_at && row.parent_id === input.id)) return 'validation.stackChild'
  if (input.parent_id) {
    const parent = all.find((row) => row.id === input.parent_id && !row.deleted_at)
    if (!parent) return 'validation.parentMissing'
    if (parent.kind === 'stack') return 'validation.stackChild'
    if (input.parent_id === input.id) return 'validation.cycle'
    let cursor: string | null = parent.parent_id
    const seen = new Set([input.id, parent.id])
    while (cursor) {
      if (seen.has(cursor)) return 'validation.cycle'
      seen.add(cursor)
      cursor = all.find((row) => row.id === cursor && !row.deleted_at)?.parent_id ?? null
    }
    // The parent itself must not become level five.
    if (locationDepth(parent, all) >= 4) return 'validation.depth'
  }
  const name = input.name.trim().toLowerCase()
  if (all.some((row) => !row.deleted_at && row.id !== input.id && row.parent_id === input.parent_id && row.name.toLowerCase() === name)) {
    return 'validation.nameTaken'
  }
  if (all.filter((row) => !row.deleted_at).length >= LIMITS.location && !all.some((row) => row.id === input.id)) {
    return 'validation.limitLocations'
  }
  void boxes
  return null
}

export function validateDelete(
  entity: keyof typeof LIMITS & ('section' | 'location'),
  id: string,
  rows: (SectionRow | LocationRow)[],
  boxes: BoxRow[],
): MessageKey | null {
  if (entity === 'section') {
    if (boxes.some((box) => !box.deleted_at && box.section_id === id)) return 'validation.deleteSection'
  } else {
    if (rows.some((row) => !row.deleted_at && (row as LocationRow).parent_id === id)) return 'validation.deleteLocation'
    if (boxes.some((box) => !box.deleted_at && box.location_id === id)) return 'validation.deleteLocation'
  }
  return null
}

export function validateBox(
  input: { name: string; notes: string; icon?: string },
  boxes: BoxRow[],
  id: string,
): MessageKey | null {
  if ([...input.name].length > 80) return 'validation.boxName'
  if ([...input.notes].length > 2000) return 'validation.notes'
  if (boxes.filter((box) => !box.deleted_at).length >= LIMITS.box && !boxes.some((box) => box.id === id)) {
    return 'validation.limitBoxes'
  }
  return null
}

export function validateItem(input: Partial<ItemRow>, items: ItemRow[], id: string): MessageKey | null {
  const name = (input.name ?? '').trim()
  if (name.length < 1 || [...name].length > 80) return 'validation.itemName'
  if ((input.quantity ?? 1) < 0) return 'validation.quantity'
  const unit = input.unit || 'pcs'
  if (!UNITS.includes(unit) && [...unit].length > 16) return 'validation.unit'
  if (input.expiry && !/^\d{4}-\d{2}-\d{2}$/.test(input.expiry)) return 'validation.expiry'
  if (input.barcode && !/^\d{8}$|^\d{12}$|^\d{13}$/.test(input.barcode)) return 'validation.barcode'
  if ([...(input.notes ?? '')].length > 2000) return 'validation.notes'
  if (items.filter((item) => !item.deleted_at).length >= LIMITS.item && !items.some((item) => item.id === id)) {
    return 'validation.limitItems'
  }
  return null
}

export function validateBatchCount(count: number): MessageKey | null {
  return Number.isInteger(count) && count >= 1 && count <= 104 ? null : 'validation.batchCount'
}
