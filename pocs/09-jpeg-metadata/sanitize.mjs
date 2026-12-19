// Dependency-free JPEG metadata removal. Compressed scan bytes are copied verbatim.
export function stripJPEGMetadataBytes(source) {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source)
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Not a JPEG')
  const parts = [bytes.subarray(0, 2)]
  let changed = false
  let offset = 2
  while (offset < bytes.length) {
    const start = offset
    if (bytes[offset] !== 0xff) throw new Error('Malformed JPEG marker')
    while (offset < bytes.length && bytes[offset] === 0xff) offset++
    if (offset >= bytes.length) throw new Error('Truncated JPEG marker')
    const marker = bytes[offset++]
    if (marker === 0xda) {
      if (offset + 2 > bytes.length) throw new Error('Truncated JPEG scan header')
      const length = (bytes[offset] << 8) | bytes[offset + 1]
      if (length < 2 || offset + length > bytes.length) throw new Error('Invalid JPEG scan length')
      parts.push(bytes.subarray(start))
      return { bytes: new Blob(parts, { type: 'image/jpeg' }), changed }
    }
    if (marker === 0xd9) throw new Error('JPEG has no image scan')
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(bytes.subarray(start, offset))
      continue
    }
    if (offset + 2 > bytes.length) throw new Error('Truncated JPEG segment')
    const length = (bytes[offset] << 8) | bytes[offset + 1]
    if (length < 2 || offset + length > bytes.length) throw new Error('Invalid JPEG segment length')
    const end = offset + length
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) changed = true
    else parts.push(bytes.subarray(start, end))
    offset = end
  }
  throw new Error('JPEG has no image scan')
}
