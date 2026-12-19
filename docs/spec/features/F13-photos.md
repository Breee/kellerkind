# F13 — Photos

Phase: 4. Depends: F08, F11. PoC: `04-photo-ingest`. [data-model.md](../data-model.md) KK-DM-07, [sync.md](../sync.md) KK-SYNC-06.

## Requirements

- F13-01 One photo per box, one per item, replaceable, removable.
- F13-02 Capture from camera or pick from library. Ingest: JPEG, longest side 1600, quality 75, reject >64 MiB original. Canvas removes original camera metadata; then remove JPEG APP1 (EXIF/XMP), APP13 (IPTC) and comment segments, including WebKit-generated metadata, without re-encoding the processed pixels. Hash only the sanitized bytes. The processed JPEG remains limited to 8 MiB and the server rejects any remaining metadata.
- F13-03 Show immediately from IndexedDB blob; upload in background.
- F13-04 Authenticated GET. No public photo URL.
- F13-05 Quota: if IndexedDB full, refuse new photos with banner, do not corrupt the queue.
- F13-06 Missing blob after pull: placeholder, fetch lazy.

## Offline

Capture works. Upload waits.

## Edge cases

- HEIC from iPhone: convert or reject with "JPEG/PNG only" — PoC decides; if convert needs a lib, only if the PoC shows it works without a workaround.

## GOOD

A photo of the box side is enough when the QR is torn.

## DONE

- [x] PoC ingest strips EXIF (strings on file empty for GPS)
- [x] Offline take → online appears on second device
- [x] 8 MB+ rejected

## Implementation note

`photo_id` is the ULID of the photo row; SHA-256 is only the blob key. Selecting identical bytes reuses an existing row (the server rejects a second row with the same hash), and replacing keeps that id. Blobs are cached in IndexedDB and uploaded before the referring mutations.
