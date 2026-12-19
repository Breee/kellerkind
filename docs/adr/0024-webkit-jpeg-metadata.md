# 0024 — Remove WebKit-generated JPEG metadata locally

Status: accepted (2026-12-19). Changes F13-02 and F17-10. Issue: #86. Supersedes ADR 0023's assumption that canvas alone always removes every EXIF segment.

## Context

Safari/iPhone photos processed by canvas were rejected by the server because WebKit may write a fresh EXIF APP1 segment to the resulting JPEG. Measurements of WebKit 26 found generated ColorSpace and pixel-dimension tags, not original GPS/camera/date fields. Our server's intentional privacy check rejects every APP1 segment, while PoC 04 tested only Chromium.

## Options considered

- Accept an allowlisted WebKit EXIF block: smaller, but weakens the simple server invariant and requires trusting tag-level parsing.
- Strip originals on the server: raw private metadata would leave the device and the content-addressed upload hash would no longer match the stored derivative without an API change.
- After canvas, remove metadata segments locally, then hash and upload the sanitized bytes. Validate the structure and leave compressed scan data unchanged.

## Decision

Use a dependency-free JPEG marker parser in `web/src/lib/jpegMetadata.ts`. Drop APP1 (EXIF and XMP), APP13 (IPTC) and COM segments; retain decoding segments, ICC profile and the entire scan unchanged. Malformed input fails without changing local data. Compute SHA-256 only after sanitization. Keep server-side full-image and metadata verification.

Explicit Retry applies the same transform to a previously blocked processed blob. The photo ID and box/item references stay unchanged; the new SHA-256, byte count, blob and queued photo payload commit atomically. The previous local blob is retained, unrelated mutations continue, and replacement/discard remain explicit user decisions. A live collision with another photo's sanitized hash is an actionable error.

## Consequences

Sensitive original metadata does not leave the browser and Safari-generated metadata cannot violate the server's invariant. There is no second lossy JPEG encode. A small bounded header parse is added to ingestion and explicit Retry. Real-device Safari coverage is still required for browser interoperability; [PoC 09](../../pocs/09-jpeg-metadata/README.md) and unit/e2e fixtures prove the byte transformation and upload contract, not every iOS encoder.

Sources: [WebKit canvas encoder change](https://github.com/WebKit/WebKit/commit/40c110f7c75d77cc430a789e9e510b27037b8c6c), [cross-engine metadata measurements](https://dev.to/lighterpics/canvas-re-encode-in-chromium-firefox-and-webkit-0-of-3586-files-kept-gps-xmp-or-iptc-124f).
