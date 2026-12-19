import { describe, expect, it } from 'vitest'
import { stripJPEGMetadataBytes } from './jpegMetadata'

const bytes = (values: number[]) => Uint8Array.from(values)
const segment = (marker: number, payload: number[]) => bytes([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload])
const text = (value: string) => [...value].map((c) => c.charCodeAt(0))
const scan = segment(0xda, [0, 8, 1, 1, 0, 0, 63, 0])
const pixels = bytes([0x12, 0xff, 0x00, 0xab, 0xff, 0xd9])
const required = segment(0xc0, [8, 0, 1, 0, 1])

describe('processed JPEG metadata', () => {
  it('removes WebKit EXIF/XMP/IPTC/comments and preserves scan bytes', async () => {
    const input = bytes([0xff, 0xd8, ...segment(0xe0, text('JFIF\0')),
      ...segment(0xe1, [...text('Exif\0\0'), 1, 2, 3]), ...required,
      ...segment(0xe1, text('http://ns.adobe.com/xap/1.0/\0private')),
      ...segment(0xed, text('Photoshop 3.0\0private')), ...segment(0xfe, text('private')), ...scan, ...pixels])
    const result = stripJPEGMetadataBytes(input)
    const expected = bytes([0xff, 0xd8, ...segment(0xe0, text('JFIF\0')), ...required, ...scan, ...pixels])
    expect(result.changed).toBe(true)
    expect(new Uint8Array(await result.bytes.arrayBuffer())).toEqual(expected)
    expect(stripJPEGMetadataBytes(expected).changed).toBe(false)
  })

  it('rejects malformed markers, lengths and JPEGs without a scan', () => {
    for (const input of [new Uint8Array(), bytes([0xff, 0xd8, 0xff]),
      bytes([0xff, 0xd8, 0xff, 0xe1, 0, 1]), bytes([0xff, 0xd8, 0xff, 0xd9]),
      bytes([0xff, 0xd8, 0x01, 0xda])]) {
      expect(() => stripJPEGMetadataBytes(input)).toThrow()
    }
  })
})
