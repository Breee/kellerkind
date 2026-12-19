import assert from 'node:assert/strict'
import { stripJPEGMetadataBytes } from './sanitize.mjs'

const bytes = (values) => Uint8Array.from(values)
const segment = (marker, payload) => bytes([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload])
const scan = segment(0xda, [0, 8, 1, 1, 0, 0, 63, 0])
const pixels = bytes([0x12, 0xff, 0x00, 0xab, 0xff, 0xd9])
const required = segment(0xc0, [8, 0, 1, 0, 1])
const exif = segment(0xe1, [...Buffer.from('Exif\0\0'), 1, 2, 3])
const xmp = segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0private'))
const iptc = segment(0xed, Buffer.from('Photoshop 3.0\0private'))
const comment = segment(0xfe, Buffer.from('private comment'))
const input = bytes([0xff, 0xd8, ...segment(0xe0, Buffer.from('JFIF\0')), ...exif, ...required, ...xmp, ...iptc, ...comment, ...scan, ...pixels])
const result = await stripJPEGMetadataBytes(input)
const output = new Uint8Array(await result.bytes.arrayBuffer())
assert.equal(result.changed, true)
assert.deepEqual(output, bytes([0xff, 0xd8, ...segment(0xe0, Buffer.from('JFIF\0')), ...required, ...scan, ...pixels]))
assert.equal(Buffer.from(output).includes(Buffer.from('Exif\0\0')), false)
assert.equal(Buffer.from(output).includes(Buffer.from('private')), false)
assert.deepEqual(output.subarray(-pixels.length), pixels, 'compressed image bytes must be unchanged')
const clean = stripJPEGMetadataBytes(output)
assert.equal(clean.changed, false)
assert.deepEqual(new Uint8Array(await clean.bytes.arrayBuffer()), output)

for (const malformed of [new Uint8Array(), bytes([0xff, 0xd8, 0xff]), bytes([0xff, 0xd8, 0xff, 0xe1, 0, 1]), bytes([0xff, 0xd8, 0xff, 0xd9])]) {
  assert.throws(() => stripJPEGMetadataBytes(malformed))
}
console.log('PASS: EXIF/XMP/IPTC/comments removed; scan bytes retained; malformed inputs rejected')
