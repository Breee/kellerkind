import type { BoxRow, CodeRow, ItemRow, LocationRow } from '@/replica/types'
import { boxCode, locationPath } from './paths'
import { quantityStep } from './boxview'

export interface BarcodePresence {
  item: ItemRow
  box: string
  path: string
}

/** All stored occurrences, including empty rows (their barcode still identifies the product). */
export function barcodePresence(
  items: ItemRow[], boxes: BoxRow[], locations: LocationRow[], codes: CodeRow[], barcode: string,
): BarcodePresence[] {
  return items.flatMap((item) => {
    if (item.deleted_at || item.barcode !== barcode) return []
    const box = boxes.find((row) => row.id === item.box_id && !row.deleted_at)
    if (!box) return []
    return [{
      item,
      box: box.name || boxCode(codes, box.id)?.code || '',
      path: locationPath(box.location_id, locations).join(' / '),
    }]
  }).sort((a, b) => a.box.localeCompare(b.box) || (a.item.expiry ?? '').localeCompare(b.item.expiry ?? ''))
}

/** A resolved confirmation must never overtake a later local quantity edit. */
export function takeQuantity(item: ItemRow, expectedQuantity: number, boxId: string, barcode: string): number | null {
  if (item.deleted_at || item.box_id !== boxId || item.barcode !== barcode || item.quantity !== expectedQuantity || expectedQuantity <= 0) return null
  return Math.max(0, item.quantity - quantityStep(item.unit))
}

export function productUrl(barcode: string): string {
  return `https://world.openfoodfacts.org/product/${encodeURIComponent(barcode)}`
}
