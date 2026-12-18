import { CLIENT_HEADER } from './api'
import { localeTag } from './i18n'

export interface ProductLookup {
  barcode: string
  product_name: string
  brand: string
  quantity: string
}

export function validBarcode(value: string): boolean {
  return /^\d{8}$|^\d{12}$|^\d{13}$/.test(value.trim())
}

export class LookupError extends Error {
  constructor(readonly code: 'not_found' | 'upstream_unavailable' | 'invalid' | 'rate_limited', message: string) {
    super(message)
    this.name = 'LookupError'
  }
}

const TIMEOUT_MS = 3000

// F14: a short, bounded proxy call. OFF text is returned as plain data and
// rendered with textContent by React — never as HTML.
export async function lookupBarcode(barcode: string): Promise<ProductLookup> {
  if (!validBarcode(barcode)) throw new LookupError('invalid', 'barcode.invalid')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(`/api/lookup/barcode/${encodeURIComponent(barcode.trim())}`, {
      credentials: 'include',
      signal: controller.signal,
      headers: { 'X-Kellerkind-Client': CLIENT_HEADER, 'Accept-Language': localeTag() },
    })
  } catch {
    throw new LookupError('upstream_unavailable', 'barcode.unavailable')
  } finally {
    clearTimeout(timer)
  }
  const data = await response.json().catch(() => null) as (Partial<ProductLookup> & { error?: string }) | null
  if (response.status === 404) throw new LookupError('not_found', 'barcode.notFound')
  if (!response.ok) {
    if (response.status === 503 && data?.error === 'rate_limited') {
      throw new LookupError('rate_limited', 'barcode.rateLimited')
    }
    if (response.status === 400) throw new LookupError('invalid', 'barcode.invalid')
    throw new LookupError('upstream_unavailable', 'barcode.unavailable')
  }
  if (!data) throw new LookupError('upstream_unavailable', 'barcode.unavailable')
  if (typeof data.product_name !== 'string') {
    throw new LookupError('upstream_unavailable', 'barcode.unavailable')
  }
  return {
    barcode,
    product_name: data.product_name,
    brand: typeof data.brand === 'string' ? data.brand : '',
    quantity: typeof data.quantity === 'string' ? data.quantity : '',
  }
}
