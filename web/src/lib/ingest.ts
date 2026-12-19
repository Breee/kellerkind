// Browser-side photo ingest. Dependency-free: this file is copied into the app.
// Canvas removes original camera metadata; a final segment pass also removes
// WebKit's generated EXIF/XMP/IPTC/comment segments before hashing/upload.

export const MAX_ORIGINAL_BYTES = 64 * 1024 * 1024; // 64 MiB
export const MAX_EDGE = 1600;
import { stripJPEGMetadata } from './jpegMetadata'

export const JPEG_QUALITY = 0.75;

export class PhotoTooLargeError extends Error {
  constructor(readonly bytes: number) {
    super(`original image is ${bytes} bytes (limit ${MAX_ORIGINAL_BYTES} bytes / 64 MB)`);
    this.name = 'PhotoTooLargeError';
  }
}

export class UnsupportedImageError extends Error {
  constructor(readonly cause: unknown) {
    super('image could not be decoded');
    this.name = 'UnsupportedImageError';
  }
}

export class UnsupportedImageTypeError extends Error {
  constructor(readonly declaredType: string) {
    super('JPEG/PNG/WebP only — convert the image on your device');
    this.name = 'UnsupportedImageTypeError';
  }
}

// Magic bytes only: file.type and the extension are both untrusted (e.g. an
// iPhone HEIC renamed to .jpg often arrives with type "image/jpeg").
export function isSupportedImage(head: Uint8Array): boolean {
  const jpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const png = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
    head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a;
  const riff = String.fromCharCode(...head.subarray(0, 4)) === 'RIFF';
  const webp = riff && String.fromCharCode(...head.subarray(8, 12)) === 'WEBP';
  return jpeg || png || webp;
}

export interface IngestResult {
  blob: Blob;
  sha256: string;
  width: number;
  height: number;
  originalBytes: number;
}

export async function ingestPhoto(file: File): Promise<IngestResult> {
  if (file.size > MAX_ORIGINAL_BYTES) {
    throw new PhotoTooLargeError(file.size);
  }
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!isSupportedImage(head)) {
    throw new UnsupportedImageTypeError(file.type || 'unknown');
  }
  if (typeof OffscreenCanvas === 'undefined') {
    throw new Error('OffscreenCanvas is unavailable');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (cause) {
    throw new UnsupportedImageError(cause);
  }

  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('2D canvas context unavailable');
  }
  try {
    ctx.drawImage(bitmap, 0, 0, width, height);
  } finally {
    bitmap.close();
  }

  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  const clean = await stripJPEGMetadata(blob);
  const digest = await crypto.subtle.digest('SHA-256', await clean.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { blob: clean, sha256, width, height, originalBytes: file.size };
}
