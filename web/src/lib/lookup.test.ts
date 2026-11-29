import { describe, expect, it } from 'vitest'
import { LookupError, validBarcode } from './lookup'

describe('barcode normalisation (F14)', () => {
  it('accepts only EAN-8, UPC-A and EAN-13 digits', () => {
    expect(validBarcode('96385074')).toBe(true)
    expect(validBarcode('036000291452')).toBe(true)
    expect(validBarcode('4006040197218')).toBe(true)
    expect(validBarcode(' 4006040197218 ')).toBe(true)
    expect(validBarcode('1234567')).toBe(false)
    expect(validBarcode('123456789')).toBe(false)
    expect(validBarcode('12345678901234')).toBe(false)
    expect(validBarcode('40060401972X8')).toBe(false)
    expect(validBarcode('https://x/b/4006040197218')).toBe(false)
  })

  it('carries a typed reason for the three user-visible failures', () => {
    expect(new LookupError('not_found', 'm').code).toBe('not_found')
    expect(new LookupError('upstream_unavailable', 'm').code).toBe('upstream_unavailable')
    expect(new LookupError('invalid', 'm').code).toBe('invalid')
  })
})
