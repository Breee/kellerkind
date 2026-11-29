---
status: accepted
date: 2026-11-29
deciders: bree
---

# 12. zxing-wasm decodes QR and product barcodes

## Context

F10 needs QR decode from the phone camera, F14 needs EAN-13/EAN-8/UPC-A. Both must work with no network. PoCs [02](../../pocs/02-qr-camera/README.md) and [03](../../pocs/03-barcode/README.md) looked at the native `BarcodeDetector`, `barcode-detector`, `zxing-wasm`, `qr-scanner`, `@zxing/browser`, `html5-qrcode` and `jsQR`.

## Decision

`zxing-wasm` 3.1.8, `zxing-wasm/reader` subpath, for both QR and product barcodes. The `zxing_reader.wasm` file is self-hosted (`prepareZXingModule` with `locateFile`) and precached by the service worker. Native `BarcodeDetector` is not used: missing on iOS Safari (flag), Firefox and desktop Linux Chrome.

## Consequences

- One dependency, one code path on every browser; about 946 kB wasm in the precache.
- Without the `locateFile` override the library loads from a CDN and fails offline; a test must assert no external request.
- Proven only with a fake camera in Chromium. A real phone in a dim cellar is still to be checked by a person.
