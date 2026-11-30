import { chromium, devices } from '../../web/node_modules/playwright/index.mjs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const browser = await chromium.launch()
const context = await browser.newContext({ ...devices['Pixel 7'] })
const page = await context.newPage()
await page.goto('file://' + fileURLToPath(new URL('./index.html', import.meta.url)))
const cdp = await context.newCDPSession(page)
const cell = (await page.locator('#grid').boundingBox()).width / 12
const origin = await page.locator('#grid').boundingBox()
const at = (cx, cy) => ({ x: origin.x + cx * cell, y: origin.y + cy * cell })
async function drag(from, to) {
  const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] })
  await touch('touchStart', from)
  for (let i = 1; i <= 8; i++) await touch('touchMove', { x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 })
  await touch('touchEnd')
}
const get = (id) => page.evaluate((id) => window.blocks.find((b) => b.id === id), id)

await drag(at(1, 1), at(1, 5))                       // move A four rows down
assert.deepEqual(await get('a'), { id: 'a', name: 'Regal A', x: 0, y: 4, w: 4, h: 2 })
console.log('touch drag snaps to cells: ok')
await drag(at(3.8, 5.8), at(4.8, 7.8))               // corner handle: +1 col, +2 rows
assert.deepEqual(await get('a'), { id: 'a', name: 'Regal A', x: 0, y: 4, w: 5, h: 4 })
console.log('corner resize snaps to cells: ok')
await drag(at(1, 5), at(6, 5))                       // would overlap B: stops at the last free column
assert.equal((await get('a')).x, 1)
console.log('overlap refused: ok')
await drag(at(2, 5), at(2, 14))                      // would leave the grid: clamped to the last row that fits
assert.equal((await get('a')).y, 8)
console.log('grid edge clamps: ok')
await page.reload()
assert.equal((await get('a')).y, 8)
console.log('state survives reload: ok')
await page.screenshot({ path: fileURLToPath(new URL('./result.png', import.meta.url)) })
await browser.close()
console.log('POC 07: ALL CHECKS PASSED')
