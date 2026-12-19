// WebKit may write a fresh APP1 block when canvas exports JPEG. Remove
// metadata segments after canvas processing; compressed pixels stay unchanged.
export function stripJPEGMetadataBytes(source: Uint8Array<ArrayBuffer>): { bytes: Blob; changed: boolean } {
  if (source.length < 4 || source[0] !== 0xff || source[1] !== 0xd8) throw new Error('Not a JPEG')
  const parts = [source.subarray(0, 2)]
  let changed = false
  let offset = 2
  while (offset < source.length) {
    const start = offset
    if (source[offset] !== 0xff) throw new Error('Malformed JPEG marker')
    while (offset < source.length && source[offset] === 0xff) offset++
    if (offset >= source.length) throw new Error('Truncated JPEG marker')
    const marker = source[offset++]
    if (marker === 0xda) {
      if (offset + 2 > source.length) throw new Error('Truncated JPEG scan header')
      const length = (source[offset] << 8) | source[offset + 1]
      if (length < 2 || offset + length > source.length) throw new Error('Invalid JPEG scan length')
      parts.push(source.subarray(start))
      return { bytes: new Blob(parts, { type: 'image/jpeg' }), changed }
    }
    if (marker === 0xd9) throw new Error('JPEG has no image scan')
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(source.subarray(start, offset))
      continue
    }
    if (offset + 2 > source.length) throw new Error('Truncated JPEG segment')
    const length = (source[offset] << 8) | source[offset + 1]
    if (length < 2 || offset + length > source.length) throw new Error('Invalid JPEG segment length')
    const end = offset + length
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) changed = true
    else parts.push(source.subarray(start, end))
    offset = end
  }
  throw new Error('JPEG has no image scan')
}

export async function stripJPEGMetadata(blob: Blob): Promise<Blob> {
  return stripJPEGMetadataBytes(new Uint8Array(await blob.arrayBuffer())).bytes
}
