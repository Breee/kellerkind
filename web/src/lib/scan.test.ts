import { describe, expect, it } from 'vitest'
import { parsePayload } from './scan'

const origin = 'https://kellerkind.wachter.sh'

describe('QR payload parsing', () => {
  it('accepts bare codes and exact Kellerkind label URLs', () => {
    expect(parsePayload('  igel-birne-427 ')).toBe('IGEL-BIRNE-427')
    expect(parsePayload(`${origin}/b/IGEL-BIRNE-427`)).toBe('IGEL-BIRNE-427')
    expect(parsePayload('https://other.local/b/IGEL-BIRNE-427')).toBe('IGEL-BIRNE-427')
    expect(parsePayload(`${origin}/b/igel-birne-427`)).toBe('IGEL-BIRNE-427')
  })

  it('accepts an exact label path on any HTTP host', () => {
    expect(parsePayload('https://kellerkind.localhost/b/IGEL-BIRNE-427')).toBe('IGEL-BIRNE-427')
    expect(parsePayload('http://kellerkind.localhost/b/IGEL-BIRNE-427')).toBe('IGEL-BIRNE-427')
    expect(parsePayload('https://example.com/b/IGEL-BIRNE-427')).toBe('IGEL-BIRNE-427')
  })

  it('rejects look-alike paths and unrelated text', () => {
    expect(parsePayload(`prefix ${origin}/b/IGEL-BIRNE-427`)).toBeNull()
    expect(parsePayload(`${origin}/other/b/IGEL-BIRNE-427`)).toBeNull()
    expect(parsePayload(`${origin}/b/IGEL-BIRNE-427/extra`)).toBeNull()
    expect(parsePayload(`${origin}/b/IGEL-BIRNE-427?next=box`)).toBeNull()
    expect(parsePayload(`${origin}/b/IGEL-BIRNE-427#box`)).toBeNull()
    expect(parsePayload(`${origin}/b/IGEL%2DBIRNE%2D427`)).toBeNull()
    expect(parsePayload(`${origin}/b/AB`)).toBeNull()
    expect(parsePayload(`${origin}/b/A--B`)).toBeNull()
    expect(parsePayload('javascript:/b/IGEL-BIRNE-427')).toBeNull()
  })

  it('keeps barcode parsing unchanged', () => {
    expect(parsePayload('3017620422003', 'barcode')).toBe('3017620422003')
    expect(parsePayload('IGEL-BIRNE-427', 'barcode')).toBeNull()
  })
})
