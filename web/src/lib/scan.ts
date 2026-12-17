import { isValidCode } from '@/replica/validation'

export function parsePayload(text: string, mode: 'qr' | 'barcode' = 'qr'): string | null {
  const value = text.trim()
  if (mode === 'barcode') {
    const barcode = value.toUpperCase()
    return /^\d{8}$|^\d{12}$|^\d{13}$/.test(barcode) ? barcode : null
  }
  if (isValidCode(value)) return value.toUpperCase()
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username || url.password || url.search || url.hash) return null
    const match = url.pathname.match(/^\/b\/([0-9A-Za-z-]+)$/)
    const code = match?.[1]?.toUpperCase() ?? ''
    return isValidCode(code) ? code : null
  } catch {
    return null
  }
}
