import { isValidCode } from '@/replica/validation'

const STORAGE_KEY = 'kellerkind-public-origin'
let publicOrigin = globalThis.localStorage?.getItem(STORAGE_KEY) ?? ''

// The public URL is non-secret instance configuration, supplied by /api/health.
export function setPublicOrigin(baseUrl: string | undefined): void {
  if (!baseUrl) return
  try {
    const url = new URL(baseUrl)
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      publicOrigin = url.origin
      globalThis.localStorage?.setItem(STORAGE_KEY, publicOrigin)
    }
  } catch {
    // The current origin still works if an old server does not send base_url.
  }
}

export function parsePayload(
  text: string,
  mode: 'qr' | 'barcode' = 'qr',
  currentOrigin = globalThis.location?.origin ?? '',
): string | null {
  const value = text.trim()
  if (mode === 'barcode') {
    const barcode = value.toUpperCase()
    return /^\d{8}$|^\d{12}$|^\d{13}$/.test(barcode) ? barcode : null
  }
  if (isValidCode(value)) return value.toUpperCase()
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.origin !== currentOrigin && url.origin !== publicOrigin) return null
    if (url.username || url.password || url.search || url.hash) return null
    const match = url.pathname.match(/^\/b\/([0-9A-Za-z-]+)$/)
    const code = match?.[1]?.toUpperCase() ?? ''
    return isValidCode(code) ? code : null
  } catch {
    return null
  }
}
