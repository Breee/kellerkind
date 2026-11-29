# PoC 03 — decode an EAN-13 product barcode from the phone camera, fully on-device

## Question

Can the camera decode an EAN-13 product barcode on-device, with no network, on iOS Safari,
Android Chrome and Firefox? Same architecture as PoC 02, different symbology.

## Research (done before choosing a library, 2026-11-29)

### Native `BarcodeDetector` API

| Browser | Support today | Notes |
|---|---|---|
| Chrome for Android | **Yes**, since 83 | Full support; delegates to platform libraries (Google Play Services). |
| Chrome desktop (Linux/Windows) | **No** | "Partial" in tables means ChromeOS and macOS only. |
| Safari on iOS | **No** (off by default) | Since Safari 17 behind the *Shape Detection API* preference/flag. All iOS browsers use WebKit. |
| Firefox / Firefox for Android | **No** | `version_added: false`, bug 1553738. |
| Samsung Internet / Android WebView | Yes (mirror of Chrome Android) | — |

MDN marks it **experimental / limited availability**, secure context required. Even where the API
exists, `getSupportedFormats()` must be checked: EAN-13 is not guaranteed everywhere. It cannot be
the only decoder for Kellerkind.

Sources:
- <https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector>
- <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/BarcodeDetector.json>
- <https://caniuse.com/mdn-api_barcodedetector>
- <https://developer.chrome.com/docs/capabilities/shape-detection>
- <https://whatpwacando.today/barcode>

### Candidate libraries

Sizes: JS min+gzip from Bundlephobia API; publish dates from `npm view <pkg> time.<version>`.

| Library | Version / last release | Maintained? | Licence | EAN-13 + EAN-8 / UPC-A + QR | Offline (no CDN at runtime)? | Bundle size |
|---|---|---|---|---|---|---|
| **zxing-wasm** | **3.1.8 / 2026-11-24** | **Yes**, monthly releases | MIT (zxing-cpp Apache-2.0, zint BSD-3) | **Yes** — `EAN13`, `EAN8`, `UPCA`, `QRCode` | **Yes** with `prepareZXingModule({overrides:{locateFile}})` to a self-hosted `.wasm`; default is jsDelivr CDN | 41.4 kB min / 14.3 kB gzip JS + `.wasm` |
| barcode-detector | 3.2.5 / 2026-11-24 | Yes | MIT | Yes (`ean_13`, `ean_8`, `upc_a`, `qr_code`) — wraps zxing-wasm | Same `locateFile` override needed | 44.6 kB min / 15.0 kB gzip + transitive wasm |
| @zxing/browser + @zxing/library | 0.2.1 / 2026-07-06; 0.23.0 / 2026-04-29 | Yes, maintenance mode | MIT + Apache-2.0 | Yes (`BrowserMultiFormatReader`) | Yes — pure JS | 27.3 kB / 7.0 kB gzip + 456 kB / 120 kB gzip |
| html5-qrcode | 2.3.8 / 2023-04-15 | **No** — maintenance mode | Apache-2.0 | Yes (`EAN_13`, `EAN_8`, `UPC_A`) | Yes — bundles ZXing-JS | 370 kB min / 107 kB gzip |
| qr-scanner (nimiq) | 1.4.2 / 2022-11-23 | **No** — abandoned | MIT | **QR only** | Yes, worker must be bundled | 15.9 kB / 5.6 kB gzip + worker 44 kB |
| jsQR | 1.4.0 / 2021-04-24 | **No** — frozen | Apache-2.0 | **QR only** | Yes, pure JS | 130 kB min / 46.4 kB gzip |

Sources:
- zxing-wasm: <https://www.npmjs.com/package/zxing-wasm>, <https://unpkg.com/zxing-wasm@3.1.8/README.md>, <https://github.com/Sec-ant/zxing-wasm>
- barcode-detector: <https://www.npmjs.com/package/barcode-detector>, <https://github.com/Sec-ant/barcode-detector>
- @zxing/browser: <https://www.npmjs.com/package/@zxing/browser>, <https://github.com/zxing-js/browser>; @zxing/library: <https://www.npmjs.com/package/@zxing/library>
- html5-qrcode: <https://www.npmjs.com/package/html5-qrcode>, <https://github.com/mebjas/html5-qrcode/releases>
- qr-scanner: <https://www.npmjs.com/package/qr-scanner>, <https://github.com/nimiq/qr-scanner>
- jsQR: <https://www.npmjs.com/package/jsqr>; comparison: <https://strich.io/blog/posts/open-source-javascript-barcode-scanners>

### Chosen library

**`zxing-wasm@3.1.8`, `zxing-wasm/reader` subpath** — the same single dependency as PoC 02.
It reads `EAN13` (and `EAN8`/`UPCA` if later needed), is MIT, actively maintained, works in every
browser because it is WebAssembly rather than a platform API, and can be made fully offline by
self-hosting the `.wasm`. This lets Kellerkind use one decoder for both QR and EAN.
`barcode-detector@3.2.5` is a thin native-API-shaped alternative with the same CDN default.

### Finding about the example code in the brief

`4006040197219` is **not a valid EAN-13**: for the first 12 digits `400604019721` the weighted
sum is 72, so the check digit is `(10 - 72 % 10) % 10 = 8`, not 9. `bwip-js` refuses to render it
(`bwipp.ean13badCheckDigit`), and a ZXing reader would reject it too. The fixture therefore uses
the valid code **`4006040197218`** (same product prefix, corrected check digit). This is a
property of the EAN-13 standard, not a workaround.

## What the PoC contains

- `index.html`, `src/main.ts`: `getUserMedia({video:{facingMode:"environment"}})`, continuous
  canvas → `ImageData` → `readBarcodes()` with `formats: ["EAN13"]`, result in `#result`; manual
  text input fallback; pause/clear buttons.
- `scripts/copy-wasm.mjs`, `scripts/generate-fixture.mjs` (`bwip-js` → PNG → normal and dim MJPEG
  via `ffmpeg-static` dev binary).
- `tests/decode.spec.ts`, `playwright.config.ts`: Chromium with fake camera; `normal` and `dim`
  projects; asserts local-only requests, decode, fallback and offline decode.
- `run.sh`: install → build → generate fixtures → test, non-zero on failure.

## How to run

```bash
cd pocs/03-barcode
./run.sh
```

Steps: `npm install`, `npm run build`, `npm run generate:fixture`, `npx playwright test`.
Playwright v1.65.1 matches cached Chromium v1255; otherwise `npx playwright install chromium`.

## Decisive output (real run, 2026-11-29)

```
== playwright chromium ==

Running 6 tests using 1 worker

[normal] wasm ready: http://127.0.0.1:4173/zxing_reader.wasm
[normal] RESULT=4006040197218
[normal] STATUS=decoded EAN13 from 640x480 camera frame
[normal] wasm requests: ["http://127.0.0.1:4173/zxing_reader.wasm"]
[normal] external requests: []
  ✓  1 [normal] › tests/decode.spec.ts:5:1 › decodes EAN-13 from a fake camera; wasm stays on the app origin (946ms)
[offline] context.setOffline(true) applied
[offline] RESULT=4006040197218
[offline] STATUS=decoded EAN13 from 640x480 camera frame
  ✓  2 [normal] › tests/decode.spec.ts:32:1 › decodes EAN-13 with the browser context offline (937ms)
[fallback] RESULT=4006040197218
  ✓  3 [normal] › tests/decode.spec.ts:49:1 › manual text fallback writes the typed code to #result (644ms)
[dim] wasm ready: http://127.0.0.1:4173/zxing_reader.wasm
[dim] RESULT=4006040197218
[dim] STATUS=decoded EAN13 from 640x480 camera frame
[dim] wasm requests: ["http://127.0.0.1:4173/zxing_reader.wasm"]
[dim] external requests: []
  ✓  4 [dim] › tests/decode.spec.ts:5:1 › decodes EAN-13 from a fake camera; wasm stays on the app origin (986ms)
  -  5 [dim] › tests/decode.spec.ts:32:1 › offline proof is run once with the normal fixture
[fallback] RESULT=4006040197218
  ✓  6 [dim] › tests/decode.spec.ts:49:1 › manual text fallback writes the typed code to #result (656ms)

  1 skipped
  5 passed (5.9s)
POC 03: ALL TESTS PASSED
```

Dim fixture luma (ffmpeg `signalstats`):

```
fixtures/ean13.mjpeg:     YAVG=189.830
fixtures/ean13-dim.mjpeg: YAVG=35.1906  (25% luma + noise + blur)
```

The dim EAN-13 **still decoded** in this synthetic fixture.

## Bundle / wasm size (measured from `dist/`)

```
946307  dist/zxing_reader.wasm        (924 KiB, sha256 8451d7fe72f3d8e9ced56c7b6805e8bab88a0c218bfcd25c47c0a999e8188f3d)
39470   dist/assets/index-B9hp4l8N.js (gzip 13.76 kB)
1462    dist/index.html
```

The SHA-256 equals the package-exported `ZXING_WASM_SHA256` for v3.1.8.
Fixtures: `ean13.mjpeg` 1,062,810 B, `ean13-dim.mjpeg` 1,088,541 B (git-ignored).

## Limits / honest caveats

1. **A fake camera is not a real phone in a real cellar.** The fixture is a flat, perfectly
   head-on 640×480 EAN at high quality; real low light adds autofocus hunting, motion blur, glare
   and exposure lag. 1D barcodes need a full, undistorted bar pattern and enough quiet zone — a
   dim, shaky real phone is harder than this fixture. **A real-phone check remains open for a
   human** on iOS Safari, Android Chrome and Firefox.
2. **Only Chromium was automated.** WebKit/Gecko behaviour is inferred from pure-WASM design and
   the documented `BarcodeDetector` gap, not tested here.
3. **Offline proof scope**: page + wasm load online, then `context.setOffline(true)`, then decode.
   The service-worker caching of the wasm asset belongs to the real app, not this PoC. Without the
   `locateFile` override the library fetches from jsDelivr and offline would fail.
4. `getUserMedia` requires HTTPS/localhost; production `kellerkind.local` must be HTTPS.
5. The brief's example `4006040197219` has an invalid check digit; the valid `4006040197218` was
   used. Any real product scan must handle the check digit ZXing returns.
6. Decode is restricted to `EAN13`; UPC-A/EAN-8 are supported by the library but not enabled here.
7. Manual fallback does not validate typed input. The `dim` project skips the offline test.
8. `ffmpeg-static` (GPL-3.0) is a **dev-only** fixture generator; none of it ships in the app bundle.
   Its install step fetches the binary on first `npm install`; if npm 11 blocks install scripts,
   approve it with `npm install-scripts approve ffmpeg-static`.

## Verdict

**Pass** for EAN-13 decoding and the offline architecture in Chromium, including the synthetic
25%-luma variant; no external request, decode continues with the context offline.
**Open**: real-device / real-cellar validation on iOS Safari, Android Chrome and Firefox.
