// Copy the exact reader WASM that ships with the pinned zxing-wasm version
// into Vite's public/ so zxing never falls back to the jsDelivr CDN.
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', 'zxing-wasm', 'dist', 'reader', 'zxing_reader.wasm')
const dest = join(root, 'public', 'zxing_reader.wasm')

mkdirSync(dirname(dest), { recursive: true })
copyFileSync(src, dest)
const hash = createHash('sha256').update(readFileSync(dest)).digest('hex')
console.log(`zxing_reader.wasm: ${statSync(dest).size} bytes, sha256 ${hash}`)
