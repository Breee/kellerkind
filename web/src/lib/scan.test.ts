import { afterEach, describe, expect, it } from 'vitest'
import { parsePayload, setPublicOrigin } from './scan'

const origin = 'https://kellerkind.wachter.sh'

afterEach(() => setPublicOrigin(origin))

describe('QR payload parsing', () => {
  it('accepts bare codes and exact Kellerkind label URLs', () => {
    setPublicOrigin(origin)
    expect(parsePayload('  igel-birne-427 ')).toBe('IGEL-BIRNE-427')
    expect(parsePayload(`${origin}/b/IGEL-BIRNE-427`)).toBe('IGEL-BIRNE-427')
    expect(parsePayload('https://other.local/b/IGEL-BIRNE-427', 'qr', 'https://other.local')).toBe('IGEL-BIRNE-427')
    expect(parsePayload(`${origin}/b/igel-birne-427`)).toBe('IGEL-BIRNE-427')
  })

  it('rejects foreign URLs, look-alike paths and unrelated text', () => {
    expect(parsePayload('https://example.com/b/IGEL-BIRNE-427')).toBeNull()
    expect(parsePayload(`prefix ${origin}/b/IGEL-BIRNE-427`)).toBeNull()
    expect(parsePayload(`${origin}/other/b/IGEL-BIRNE-427`)).toBeNull()
    expect(parsePayload(`${origin}/b/IGEL-BIRNE-427/extra`)).toBeNull()
    expect(parsePayload(`${origin}/b/IGEL-BIRNE-427?next=box`)).toBeNull()
    expect(parsePayload('javascript:/b/IGEL-BIRNE-427')).toBeNull()
  })

  it('keeps barcode parsing unchanged', () => {
    expect(parsePayload('3017620422003', 'barcode')).toBe('3017620422003')
    expect(parsePayload('IGEL-BIRNE-427', 'barcode')).toBeNull()
  })
})
