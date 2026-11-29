# PoC 04 — Browser photo ingest

## Question

In the browser, can we take a file from `<input type="file" accept="image/*" capture="environment">`,
reject originals > 8 MB, reject non-JPEG/PNG/WebP input by magic bytes, downscale to a longest
side of 1600 px, re-encode as JPEG quality
0.75 with EXIF removed (`createImageBitmap(file, {imageOrientation:'from-image'})` →
OffscreenCanvas → `convertToBlob('image/jpeg', 0.75)`), compute SHA-256 with
`crypto.subtle`, store the blob in IndexedDB, PUT it to Go at `/api/photos/{sha256}`,
and GET identical bytes back?

**Verdict: YES** in Chromium. All four Playwright tests pass, including magic-byte rejection
of a HEIC file even when renamed to `.jpg`. Safari/iOS and real-camera capture were
**not device-tested** (see limits).

## Research (done before writing code)

- WebKit bug [267277](https://bugs.webkit.org/show_bug.cgi?id=267277) — "[iOS] Avoid
  transcoding images on file inputs unless the set of image types is explicitly restricted"
  (RESOLVED FIXED, commit `275726@main`, 2024). It states iOS *previously* transcoded HEIC to
  JPEG unconditionally, and macOS behaviour (convert only when the accept set is explicitly
  restricted and excludes HEIC) is now matched.
- WebKit bug [303803](https://bugs.webkit.org/show_bug.cgi?id=303803) — Safari 17
  converted PNG/JPEG to HEIC for `accept="image/*, image/heic"` because `image/*` was treated
  as a literal; RESOLVED FIXED (commit `305283@main`, Jan 2026). **Conclusion: iOS conversion
  behaviour is version- and accept-list-dependent; do not rely on it.**
- [StackOverflow accepted answer](https://stackoverflow.com/questions/74856178/how-to-convert-heic-to-jpg-in-react)
  — a restricted `accept="image/jpeg"` makes iOS convert HEIF library photos to JPEG.
- [WordPress Gutenberg PR 76731](https://github.com/WordPress/gutenberg/pull/76731) and
  [MPW guide](https://www.media-processing-workflows.com/upload-fundamentals-browser-apis/mobile-and-camera-capture-uploads/converting-heic-images-to-jpeg-in-the-browser/)
  — **Safari decodes HEIC natively via `createImageBitmap`; Chrome and Firefox on desktop
  do not** (Chrome 107+ on macOS has a platform VideoDecoder path). [Araluma/heic-normalize](https://github.com/Araluma/heic-normalize)
  likewise reports no HEVC/HEIC decoding in Chrome/Firefox/Edge without a WASM fallback.
- `imageOrientation: 'from-image'`: Chrome/Edge 112+, Firefox 111+, Safari 16+/iOS 16+
  ([caniuse](https://caniuse.com/mdn-api_createimagebitmap_options_imageorientation_parameter_from-image),
  [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap)).
  It is the spec default.
- `OffscreenCanvas`: Chrome 69+, Firefox 105+, Safari 16.4 (2D-only) and full support from
  Safari/iOS 17 ([caniuse](https://caniuse.com/offscreencanvas),
  [Safari 16.4 release notes](https://developer.apple.com/documentation/safari-release-notes/safari-16_4-release-notes)).

**Implemented in `ingest.ts`:** keep `accept="image/*" capture="environment"` for the picker,
but **sniff magic bytes, never `file.type` or the extension**. Accept JPEG (`ff d8 ff`), PNG
(`89 50 4e 47 0d 0a 1a 0a`) and WebP (`RIFF....WEBP`); everything else (e.g. HEIC/HEIF,
`ftyp` + `heic`/`heix`/`mif1`/`msf1`) throws the typed `UnsupportedImageTypeError` with
`JPEG/PNG/WebP only — convert the image on your device`. The size check runs first.
Adding HEIC to `accept` makes iOS hand over an original that Chrome/Firefox cannot decode;
a lazy WASM `libheif` decoder remains a v2 option. Narrowing `accept` to
`image/jpeg,image/png` encourages iOS to transcode but is not guaranteed across iOS versions.

## Versions / dependencies

- Go 1.26.3 (stdlib only).
- Node 24.22.1, npm 11.19.1.
- `@playwright/test` / Playwright 1.65.1, Chromium 159.0.8154.6 (headless).
- Vite 8.4.0, TypeScript 7.0.2, `@types/node` 24.19.4, piexifjs 1.0.6 (dev-only, fixture generation).
- ImageMagick 7.1.2-18 Q16 (`magick`).

## Layout

| Path | Purpose |
|---|---|
| `web/ingest.ts` | **Copyable, dependency-free** ingest function |
| `web/db.ts`, `web/main.ts` | PoC-only IndexedDB + UI/test hooks |
| `main.go` | Go server on `:8766`, PUT/GET `/api/photos/{sha256}`, static page |
| `fixtures/make.mjs` | 4000x3000 JPEG with EXIF Orientation=6 + GPS via piexifjs; 35 MB noise JPEG; 24-byte HEIC signature |
| `tests/ingest.spec.ts` | Playwright assertions, JPEG segment parser, `strings` check |
| `run.sh` | install, build, fixtures, Playwright; non-zero on failure |

## How to run

```sh
cd pocs/04-photo-ingest
./run.sh
# if Playwright reports a browser revision mismatch:
npx playwright install chromium
```

`run.sh` starts the Go server automatically through Playwright's `webServer` config.
Test data is written to `.data/{sha256}.jpg` (gitignored).

## Decisive output (real run, 2026-11-29)

`./run.sh` exit code `0`:

```
== versions ==
go version go1.26.3 linux/amd64
v24.22.1
11.19.1
Version 1.65.1
== install ==
up to date in 309ms
== typecheck ==
== build frontend ==
vite v8.4.0 building client environment for production...
✓ 6 modules transformed.
server/web/index.html                0.50 kB │ gzip: 0.31 kB
server/web/assets/index-Cc1IwqOr.js  4.02 kB │ gzip: 1.89 kB
✓ built in 53ms
== fixtures ==
base.jpg: 225970 bytes
with-exif.jpg: 226214 bytes
too-big.jpg: 35011373 bytes
fake.heic: 24 bytes
== playwright ==
[WebServer] 2026/11/29 20:23:47 listening on 127.0.0.1:8766 (data=.data web=server/web)
Running 4 tests using 1 worker

ingest: 226214B -> 1200x1600 21428B sha256=e945f12cf7433ef5093952d6528a1ce6fa514d4e3cdc129d333478da4f8ba030
segments: e0,e2,db,db,c0,c4,c4,c4,c4; strings: 2791B, no Exif/GPS
  ✓  1 tests/ingest.spec.ts:32:1 › ingest: JPEG, 1600px, orientation, sha256, server round trip, no EXIF, IDB reload (1.6s)
rejected photo.heic (declared image/heic): "JPEG/PNG/WebP only — convert the image on your device"
rejected photo.jpg (declared image/jpeg): "JPEG/PNG/WebP only — convert the image on your device"
  ✓  2 tests/ingest.spec.ts:86:1 › rejects HEIC by magic bytes, including when renamed to .jpg (242ms)
oversize rejected: 35011373B, error="original image is 35011373 bytes (limit 8388608 bytes / 8 MB)"
  ✓  3 tests/ingest.spec.ts:107:1 › rejects originals larger than 8 MB before upload (144ms)
server validation: mismatch=400 nonJPEG=415 oversize=413 badPath=400
  ✓  4 tests/ingest.spec.ts:121:1 › server validates path hash, body hash, size and JPEG decoding (36ms)

  4 passed (3.1s)
```

The fixture carries EXIF Orientation=6 (`identify` reports `RightTop`) and GPS. The output
segments are `e0` (JFIF), `e2` (ICC profile), `db` (DQT), `c0` (SOF0), `c4` (DHT) — **no
APP1/`Exif` marker**, and `strings -n 3` finds no `Exif`, `GPS` or the injected
`KellerkindPoC` Make tag. 4000x3000 + Orientation=6 produced 3000x4000 bitmap pixels and
the re-encoded image is 1200x1600, proving `from-image` was applied.

## Findings for the real app

- `ingest.ts` is self-contained and can be copied verbatim; it is the only part intended
  for the app. It rejects by size **before** decoding, applies EXIF orientation, caps the
  longest edge, re-encodes at JPEG 0.75, hashes the *re-encoded* bytes, and returns the blob.
- Canvas re-encoding removes EXIF/GPS as a side effect; the ICC profile (APP2) is retained.
- The server must independently verify: path hash = SHA-256(body), body decodes as JPEG,
  body ≤ 8 MiB. It does, and PUT is idempotent (same bytes → no rewrite; different bytes
  at an existing hash → 409).
- Store the blob in IndexedDB keyed by SHA-256; it survives reload and doubles as a local cache.
- `ingest.ts` now rejects by magic bytes (JPEG/PNG/WebP only) with a typed
  `UnsupportedImageTypeError`, before any decode; `file.type` and the filename are ignored.
- Use `textContent`-style rendering for any OFF/product text on the photo screen (see PoC 06).

## Limits / failures (honest)

- **Only tested in headless Chromium 159 on Linux.** No Safari, iOS, Android, or real camera
  capture was tested; `capture="environment"` was only present in markup, Playwright used
  `setInputFiles`. Browser-support and iOS-conversion claims are source-based research.
- **HEIC is rejected, not converted.** The fixture is a synthetic 24-byte `ftyp heic`
  signature, not a real iPhone HEIC photo; no Safari/iOS decode path was exercised. Safari
  can decode HEIC natively, Chrome/Firefox cannot, so v1 rejects instead of relying on it.
- `OffscreenCanvas` absence (Safari < 16.4, older Android WebViews) raises an error; there is
  no `HTMLCanvasElement` fallback. `imageOrientation:'from-image'` is unsupported before
  Chrome/Edge 112, Firefox 111, Safari 16 — orientation would silently be wrong there.
- Re-encoding is lossy (quality 0.75) and colour-managed; output is ~21 KB from a 226 KB
  source. Orientation is baked into pixels, so the stored JPEG has no rotation metadata.
- Original-size rejection is 8 MiB; the server also caps the body at 8 MiB and reads it into
  memory. No streaming, no malware scanning beyond JPEG decoding, no authentication, no
  storage quota/GC handling in the PoC server.
- The >8 MB fixture is random-noise JPEG (~35 MB, size varies per generation); only its size
  matters for the rejection test.
- EXIF removal is asserted by APP1 absence and `strings`; it does not prove absence of every
  possible metadata form, though canvas rasterisation drops all APPn metadata except the
  generated ICC profile.
- `crypto.subtle` requires a secure context; `127.0.0.1`/localhost is treated as secure, but
  a plain-HTTP LAN address would not be.
