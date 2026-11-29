import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, '.data');
const fixture = (name: string) => path.join(root, 'fixtures', name);

interface Segment { marker: number; payload: Buffer }

function jpegSegments(bytes: Buffer): Segment[] {
  expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  const segments: Segment[] = [];
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) { i++; continue; }
    const marker = bytes[i + 1];
    if (marker === 0xda || marker === 0xd9) break; // start of scan / end of image
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const length = bytes.readUInt16BE(i + 2);
    expect(length).toBeGreaterThanOrEqual(2);
    expect(i + 2 + length).toBeLessThanOrEqual(bytes.length);
    segments.push({ marker, payload: bytes.subarray(i + 4, i + 2 + length) });
    i += 2 + length;
  }
  return segments;
}

test('ingest: JPEG, 1600px, orientation, sha256, server round trip, no EXIF, IDB reload', async ({ page, request }) => {
  const puts: string[] = [];
  page.on('request', (r) => { if (r.method() === 'PUT') puts.push(r.url()); });

  await page.goto('/');
  await page.locator('#photo').setInputFiles(fixture('with-exif.jpg'));
  await page.locator('#ingest').click();
  await expect(page.locator('#result')).toContainText('"sha256"');
  const r = JSON.parse((await page.locator('#result').textContent())!);

  expect(r.ok).toBe(true);
  expect(r.kind).toBeUndefined();
  expect(r.contentType).toBe('image/jpeg');
  expect([r.width, r.height]).toEqual([1200, 1600]); // EXIF Orientation=6 was applied
  expect(r.originalBytes).toBe(fs.statSync(fixture('with-exif.jpg')).size);
  expect(r.putStatus).toBe(200);
  expect(puts).toHaveLength(1);

  // Blob read back from IndexedDB in the browser.
  const stored = await page.evaluate((sha: string) => window.__poc.getStored(sha), r.sha256);
  expect(stored).not.toBeNull();
  expect(stored!.type).toBe('image/jpeg');
  const bytes = Buffer.from(stored!.base64, 'base64');
  expect(bytes.length).toBe(r.bytes);

  // sha256 computed by crypto.subtle matches the bytes.
  expect(crypto.createHash('sha256').update(bytes).digest('hex')).toBe(r.sha256);

  // HTTP GET returns byte-identical bytes, and the stored file on disk matches.
  const got = await request.get(`/api/photos/${r.sha256}`);
  expect(got.status()).toBe(200);
  expect(got.headers()['content-type']).toContain('image/jpeg');
  expect(Buffer.from(await got.body())).toEqual(bytes);
  const onDisk = fs.readFileSync(path.join(dataDir, `${r.sha256}.jpg`));
  expect(onDisk).toEqual(bytes);

  // No APP1 "Exif" segment (no EXIF/GPS) in the re-encoded image.
  const segments = jpegSegments(bytes);
  expect(segments.some((s) => s.marker === 0xe1 && s.payload.subarray(0, 6).toString('latin1') === 'Exif\0\0')).toBe(false);
  expect(segments.some((s) => s.marker === 0xe1)).toBe(false);
  const strings = execFileSync('strings', ['-n', '3', path.join(dataDir, `${r.sha256}.jpg`)]).toString();
  expect(strings).not.toContain('Exif');
  expect(strings).not.toContain('GPS');
  expect(strings).not.toContain('KellerkindPoC');

  // Blob survives a page reload.
  await page.reload();
  const afterReload = await page.evaluate((sha: string) => window.__poc.getStored(sha), r.sha256);
  expect(Buffer.from(afterReload!.base64, 'base64')).toEqual(bytes);

  console.log(`ingest: ${r.originalBytes}B -> ${r.width}x${r.height} ${r.bytes}B sha256=${r.sha256}`);
  console.log(`segments: ${segments.map((s) => s.marker.toString(16)).join(',')}; strings: ${strings.length}B, no Exif/GPS`);
});

test('rejects HEIC by magic bytes, including when renamed to .jpg', async ({ page }) => {
  const puts: string[] = [];
  page.on('request', (req) => { if (req.method() === 'PUT') puts.push(req.url()); });
  await page.goto('/');
  const heic = fs.readFileSync(fixture('fake.heic'));
  for (const item of [
    { name: 'photo.heic', mimeType: 'image/heic', buffer: heic },
    { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: heic },
  ]) {
    await page.locator('#photo').setInputFiles(item);
    await page.locator('#ingest').click();
    await expect(page.locator('#result')).toContainText('UnsupportedImageTypeError');
    const r = JSON.parse((await page.locator('#result').textContent())!);
    expect(r.ok).toBe(false);
    expect(r.kind).toBe('UnsupportedImageTypeError');
    expect(r.error).toContain('JPEG/PNG/WebP only');
    console.log(`rejected ${item.name} (declared ${item.mimeType}): "${r.error}"`);
  }
  expect(puts).toHaveLength(0);
});

test('rejects originals larger than 8 MB before upload', async ({ page }) => {
  const puts: string[] = [];
  page.on('request', (req) => { if (req.method() === 'PUT') puts.push(req.url()); });
  await page.goto('/');
  await page.locator('#photo').setInputFiles(fixture('too-big.jpg'));
  await page.locator('#ingest').click();
  await expect(page.locator('#result')).toContainText('PhotoTooLargeError');
  const r = JSON.parse((await page.locator('#result').textContent())!);
  expect(r.ok).toBe(false);
  expect(r.error).toContain('8 MB');
  expect(puts).toHaveLength(0);
  console.log(`oversize rejected: ${fs.statSync(fixture('too-big.jpg')).size}B, error="${r.error}"`);
});

test('server validates path hash, body hash, size and JPEG decoding', async ({ request }) => {
  const digest = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
  const good = fs.readFileSync(fixture('base.jpg'));
  const hash = digest(good);

  const mismatch = await request.put(`/api/photos/${'a'.repeat(64)}`, { data: good });
  expect(mismatch.status()).toBe(400);

  const notJpeg = await request.put(`/api/photos/${digest(Buffer.from('hello'))}`, { data: 'hello' });
  expect(notJpeg.status()).toBe(415);

  const oversize = await request.put(`/api/photos/${'b'.repeat(64)}`, { data: Buffer.alloc(9 * 1024 * 1024) });
  expect(oversize.status()).toBe(413);

  const badPath = await request.get('/api/photos/not-a-hash');
  expect(badPath.status()).toBe(400);

  console.log('server validation: mismatch=400 nonJPEG=415 oversize=413 badPath=400');
});
