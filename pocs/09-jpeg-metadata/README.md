# PoC 09 — JPEG metadata after canvas processing

Issue: #86. Decision: [ADR 0024](../../docs/adr/0024-webkit-jpeg-metadata.md).

## Question

Can the client remove EXIF/XMP/IPTC/comment segments from an already processed JPEG without changing compressed image data or adding a dependency?

## Sources

- WebKit canvas encoder: https://github.com/WebKit/WebKit/commit/40c110f7c75d77cc430a789e9e510b27037b8c6c
- Cross-engine measurements (WebKit 26 writes generated EXIF, no original GPS/camera/date): https://dev.to/lighterpics/canvas-re-encode-in-chromium-firefox-and-webkit-0-of-3586-files-kept-gps-xmp-or-iptc-124f

## Run

```sh
./run.sh
```

## Result

PASS on Node 2026-12-19: APP1, APP13 and COM segments are removed; APP0, decoding tables and the complete scan including `FF 00` and EOI bytes are retained byte-for-byte. Repeated sanitization is unchanged. Invalid SOI/markers/lengths and a missing scan throw errors. `sanitize.mjs` is the dependency-free proof; app code and tests live in `web/src/lib/jpegMetadata.ts` and `jpegMetadata.test.ts`.

This proves container transformation only. It is not a real-iPhone browser test; production validation still rejects any remaining metadata.
