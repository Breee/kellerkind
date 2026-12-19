import { describe, expect, it } from 'vitest'
import {
  JPEG_QUALITY, MAX_EDGE, MAX_ORIGINAL_BYTES, PhotoTooLargeError,
  UnsupportedImageError, UnsupportedImageTypeError, isSupportedImage,
} from './ingest'

const bytes = (...values: number[]) => new Uint8Array(values)

describe('photo ingest contract (PoC 04 intent)', () => {
  it('accepts JPEG, PNG and WebP by magic bytes only', () => {
    expect(isSupportedImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(true)
    expect(isSupportedImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(true)
    expect(isSupportedImage(new Uint8Array([
      ...[...'RIFF'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0,
      ...[...'WEBP'].map((c) => c.charCodeAt(0)),
    ]))).toBe(true)
  })

  it('rejects HEIC/HEIF even when renamed to .jpg', () => {
    expect(isSupportedImage(new Uint8Array([0, 0, 0, 0x18, ...[...'ftypheic'].map((c) => c.charCodeAt(0))]))).toBe(false)
    expect(isSupportedImage(bytes(0xff, 0xd8, 0x00))).toBe(false)
    expect(isSupportedImage(bytes(0, 0, 0, 0))).toBe(false)
  })

  it('caps originals at 64 MiB, the long edge at 1600 and JPEG quality at .75', () => {
    expect(MAX_ORIGINAL_BYTES).toBe(64 * 1024 * 1024)
    expect(MAX_EDGE).toBe(1600)
    expect(JPEG_QUALITY).toBe(0.75)
    expect(new PhotoTooLargeError(9_000_000).name).toBe('PhotoTooLargeError')
  })

  it('keeps typed errors so the UI can show one clear message per cause', () => {
    expect(new UnsupportedImageTypeError('image/heic').name).toBe('UnsupportedImageTypeError')
    expect(new UnsupportedImageError(new Error('decode')).name).toBe('UnsupportedImageError')
    expect(new UnsupportedImageTypeError('image/heic').message).toMatch(/JPEG\/PNG\/WebP only/)
    expect(new PhotoTooLargeError(65_000_000).message).toMatch(/64 MB/)
  })
})
