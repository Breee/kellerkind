import { ingestPhoto, PhotoTooLargeError, UnsupportedImageTypeError } from './ingest';
import { getPhoto, putPhoto } from './db';

const result = document.querySelector<HTMLPreElement>('#result')!;
const input = document.querySelector<HTMLInputElement>('#photo')!;
const button = document.querySelector<HTMLButtonElement>('#ingest')!;

function show(value: unknown): void {
  result.textContent = JSON.stringify(value, null, 2);
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

button.addEventListener('click', async () => {
  const file = input.files?.[0];
  if (!file) {
    show({ ok: false, kind: 'NoFile', error: 'choose a file first' });
    return;
  }
  try {
    const ingested = await ingestPhoto(file);
    const response = await fetch(`/api/photos/${ingested.sha256}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: ingested.blob,
    });
    if (!response.ok) {
      throw new Error(`PUT failed: ${response.status} ${await response.text()}`);
    }
    await putPhoto(ingested.sha256, ingested.blob);
    show({
      ok: true,
      sha256: ingested.sha256,
      width: ingested.width,
      height: ingested.height,
      originalBytes: ingested.originalBytes,
      bytes: ingested.blob.size,
      contentType: ingested.blob.type,
      putStatus: response.status,
    });
  } catch (error) {
    show({
      ok: false,
      kind: error instanceof PhotoTooLargeError ? 'PhotoTooLargeError'
        : error instanceof UnsupportedImageTypeError ? 'UnsupportedImageTypeError' : 'Error',
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

declare global {
  interface Window {
    __poc: {
      getStored(sha256: string): Promise<{ type: string; size: number; base64: string } | null>;
    };
  }
}

window.__poc = {
  async getStored(sha256) {
    const blob = await getPhoto(sha256);
    if (!blob) return null;
    return { type: blob.type, size: blob.size, base64: toBase64(await blob.arrayBuffer()) };
  },
};

show({ ready: true });
