# PoC 02 — decode the Kellerkind QR code from the phone camera, fully on-device

## Question

Can the camera decode `https://kellerkind.local/b/7K3M9QX2AB` (10-char Crockford code in a QR)
on-device, with no network, on iOS Safari, Android Chrome and Firefox?

## Research (done before choosing a library, 2026-11-29)

### Native `BarcodeDetector` API

| Browser | Support today | Notes |
|---|---|---|
| Chrome for Android | **Yes**, since 83 | Full support; delegates to platform libraries (Google Play Services). |
| Chrome desktop (Linux/Windows) | **No** | "Partial" only means ChromeOS and macOS. Linux Chrome does **not** work. |
| Safari on iOS | **No** (off by default) | Present since Safari 17 behind the *Shape Detection API* preference/flag. All iOS browsers use WebKit. |
| Firefox / Firefox for Android | **No** | `version_added: false`, bug 1553738. |
| Samsung Internet / Android WebView | Yes (mirror of Chrome Android) | — |

MDN marks the API **experimental / limited availability** and requires a secure context.
Feature detection must also check `getSupportedFormats()`, not just `"BarcodeDetector" in window`.
Conclusion: it cannot be the only decoder for Kellerkind.

Sources:
- <https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector>
- <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/BarcodeDetector.json>
- <https://caniuse.com/mdn-api_barcodedetector> (global 78.71% is misleading: desktop "partial" = ChromeOS/macOS only)
- <https://developer.chrome.com/docs/capabilities/shape-detection> ("available on macOS, ChromeOS, and Android")
- <https://whatpwacando.today/barcode> ("does not work on iOS 18" even with the flag)

### Candidate libraries

Sizes: JS min+gzip from Bundlephobia API (`https://bundlephobia.com/api/size?package=<pkg>@<ver>`);
npm publish dates from `npm view <pkg> time.<version>`. Unpacked package size where relevant.

| Library | Version / last release | Maintained? | Licence | QR + EAN-13 / EAN-8 / UPC-A | Offline (no CDN at runtime)? | Bundle size |
|---|---|---|---|---|---|---|
| **zxing-wasm** | **3.1.8 / 2026-11-24** | **Yes**, monthly releases | MIT (code from zxing-cpp Apache-2.0, zint BSD-3) | **Yes** — `QRCode`, `EAN13`, `EAN8`, `UPCA` all readable | **Yes** if `prepareZXingModule({overrides:{locateFile}})` points at a self-hosted `.wasm`; **default is jsDelivr CDN** | 41.4 kB min / 14.3 kB gzip JS + `.wasm` |
| barcode-detector | 3.2.5 / 2026-11-24 | Yes | MIT | Yes (`qr_code`, `ean_13`, …) — wraps zxing-wasm | Needs the same `locateFile` override; default is jsDelivr CDN | 44.6 kB min / 15.0 kB gzip + transitive wasm |
| @zxing/browser + @zxing/library | 0.2.1 / 2026-07-06; 0.23.0 / 2026-04-29 | Yes, maintenance mode | MIT + Apache-2.0 | Yes (`BrowserMultiFormatReader`) | Yes — pure JS, no wasm to host | 27.3 kB / 7.0 kB gzip + 456 kB / 120 kB gzip |
| html5-qrcode | 2.3.8 / 2023-04-15 | **No** — "maintenance mode", looking for owner | Apache-2.0 | Yes | Yes — bundles a ZXing-JS UMD build | 370 kB min / 107 kB gzip |
| qr-scanner (nimiq) | 1.4.2 / 2022-11-23 | **No** — abandoned | MIT | **QR only** | Yes, but needs worker script bundled | 15.9 kB / 5.6 kB gzip + worker 44 kB / 10.5 kB gzip |
| jsQR | 1.4.0 / 2021-04-24 | **No** — frozen | Apache-2.0 | **QR only** | Yes, pure JS | 130 kB min / 46.4 kB gzip |

Sources:
- zxing-wasm: <https://www.npmjs.com/package/zxing-wasm>, <https://unpkg.com/zxing-wasm@3.1.8/README.md>, <https://github.com/Sec-ant/zxing-wasm>
- barcode-detector: <https://www.npmjs.com/package/barcode-detector>, <https://github.com/Sec-ant/barcode-detector>
- @zxing/browser: <https://www.npmjs.com/package/@zxing/browser>, <https://github.com/zxing-js/browser>; @zxing/library: <https://www.npmjs.com/package/@zxing/library>
- html5-qrcode: <https://www.npmjs.com/package/html5-qrcode>, <https://github.com/mebjas/html5-qrcode/releases>
- qr-scanner: <https://www.npmjs.com/package/qr-scanner>, <https://github.com/nimiq/qr-scanner>, <https://nimiq.github.io/qr-scanner/>
- jsQR: <https://www.npmjs.com/package/jsqr>; maintenance assessment: <https://strich.io/blog/posts/open-source-javascript-barcode-scanners>

### Chosen library

**`zxing-wasm@3.1.8`, `zxing-wasm/reader` subpath.**

One dependency covers both QR and EAN (also EAN-8/UPC-A if needed later); it is actively
maintained (release 2026-11-24), MIT, and — unlike `BarcodeDetector` — is pure WebAssembly, so the
same code path runs in Chrome Android, iOS Safari and Firefox. The reader-only build is the
smallest WASM variant. Offline operation is achieved by copying `zxing_reader.wasm` from
`node_modules` into Vite's `public/` and overriding `locateFile`; no CDN request is made.
`barcode-detector@3.2.5` is a thin alternative if a native-looking `BarcodeDetector` API is
preferred, but it adds a wrapper layer and has the same CDN default.

## What the PoC contains

- `index.html`, `src/main.ts`: `getUserMedia({video:{facingMode:"environment"}})`, continuous
  canvas → `ImageData` → `readBarcodes()`, result written to `#result`; manual text input fallback;
  pause/clear buttons.
- `scripts/copy-wasm.mjs`: copies the pinned `zxing_reader.wasm` into `public/`.
- `scripts/generate-fixture.mjs`: renders the QR with `qrcode`, builds normal and "dim cellar"
  MJPEG fake-camera videos with the `ffmpeg-static` dev binary.
- `tests/decode.spec.ts` + `playwright.config.ts`: Chromium launched with
  `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream
  --use-file-for-fake-video-capture=<fixture>`; projects `normal` and `dim`; asserts local-only
  requests, decode result, manual fallback, and decode after `context.setOffline(true)`.
- `run.sh`: install → build → generate fixtures → test, exits non-zero on any failure.

## How to run

```bash
cd pocs/02-qr-camera
./run.sh
```

Individual steps: `npm install`, `npm run build`, `npm run generate:fixture`, `npx playwright test`.
Playwright v1.65.1 matches the cached Chromium v1255; if browsers are missing run
`npx playwright install chromium`.

## Decisive output (real run, 2026-11-29)

```
== playwright chromium ==

Running 6 tests using 1 worker

[normal] wasm ready: http://127.0.0.1:4173/zxing_reader.wasm
[normal] RESULT=https://kellerkind.local/b/7K3M9QX2AB
[normal] STATUS=decoded QRCode from 640x480 camera frame
[normal] wasm requests: ["http://127.0.0.1:4173/zxing_reader.wasm"]
[normal] external requests: []
  ✓  1 [normal] › tests/decode.spec.ts:5:1 › decodes the QR from a fake camera; wasm stays on the app origin (1.2s)
[offline] context.setOffline(true) applied
[offline] RESULT=https://kellerkind.local/b/7K3M9QX2AB
[offline] STATUS=decoded QRCode from 640x480 camera frame
  ✓  2 [normal] › tests/decode.spec.ts:32:1 › decodes the QR with the browser context offline (990ms)
[fallback] RESULT=7K3M9QX2AB
  ✓  3 [normal] › tests/decode.spec.ts:49:1 › manual text fallback writes the typed code to #result (686ms)
[dim] wasm ready: http://127.0.0.1:4173/zxing_reader.wasm
[dim] RESULT=https://kellerkind.local/b/7K3M9QX2AB
[dim] STATUS=decoded QRCode from 640x480 camera frame
[dim] wasm requests: ["http://127.0.0.1:4173/zxing_reader.wasm"]
[dim] external requests: []
  ✓  4 [dim] › tests/decode.spec.ts:5:1 › decodes the QR from a fake camera; wasm stays on the app origin (1.1s)
  -  5 [dim] › tests/decode.spec.ts:32:1 › offline proof is run once with the normal fixture
[fallback] RESULT=7K3M9QX2AB
  ✓  6 [dim] › tests/decode.spec.ts:49:1 › manual text fallback writes the typed code to #result (678ms)

  1 skipped
  5 passed (6.8s)
POC 02: ALL TESTS PASSED
```

Dim fixture actually is dim (ffmpeg `signalstats`, frame luma average):

```
fixtures/qr.mjpeg:     YAVG=191.396
fixtures/qr-dim.mjpeg: YAVG=35.6151   (YMAX=55)
```

The dim video is `lutyuv=y=val*0.25` + `noise=alls=12` + `gblur=sigma=0.8`; it **still decoded**.
The result above is honest: it proves tolerance to low luminance/noise/blur in this synthetic
fixture, nothing more.

## Bundle / wasm size (measured from `dist/`)

```
946307  dist/zxing_reader.wasm        (924 KiB, sha256 8451d7fe72f3d8e9ced56c7b6805e8bab88a0c218bfcd25c47c0a999e8188f3d)
39471   dist/assets/index-DTo9YgN1.js (gzip 13.76 kB)
1478    dist/index.html
```

The SHA-256 printed by `scripts/copy-wasm.mjs` equals the package's exported
`ZXING_WASM_SHA256`, i.e. the local binary is exactly the one matching v3.1.8.
`qr.mjpeg` 919,410 B, `qr-dim.mjpeg` 1,099,613 B (test fixtures only, git-ignored).

## Limits / honest caveats

1. **A fake camera is not a real phone in a real cellar.** The fixture is a perfect, flat,
   head-on 640×480 QR with deterministic noise and blur. Real low light brings autofocus hunting,
   motion blur, lens flare, exposure lag and reflections. **Real-phone check (2026-11-30):
   the owner scanned a printed label with a real phone in the app and it opened the box.** Not
   recorded: which browsers, and a genuinely dim cellar.
2. **Only Chromium was automated.** WebKit/Gecko support is inferred from the library being pure
   WASM and from the documented `BarcodeDetector` gap; it was not exercised here. Firefox on iOS
   uses WebKit, so it shares Safari's `BarcodeDetector` limitation.
3. **Offline proof scope.** The test loads the page and instantiates the wasm while online, then
   calls `context.setOffline(true)` and decodes again. This proves decoding needs no network *after*
   app+wasm load. In the real PWA the service worker must cache the built wasm asset; that is not
   part of this PoC. Omitting the `locateFile` override would fetch from jsDelivr and break offline.
4. `getUserMedia` needs a secure context (HTTPS or localhost); `kellerkind.local` must be HTTPS in
   production.
5. The manual fallback writes the typed value verbatim; it does not validate the code.
6. The `dim` project skips the offline test (offline is proven once with the normal fixture).
7. `ffmpeg-static` (GPL-3.0) is a **dev-only** fixture generator; none of it ships in the app bundle.
   Its install step fetches the binary on first `npm install`; if npm 11 blocks install scripts,
   approve it with `npm install-scripts approve ffmpeg-static`.

## Verdict

**Pass** for the decoder and offline architecture: QR decodes from a generated camera feed in
Chromium, including a 25%-luma noisy/blurry variant; the wasm is served from the app origin and no
external request is made; decoding continues with the browser context offline.
**Open**: real-device, real-cellar validation on iOS Safari, Android Chrome and Firefox.
