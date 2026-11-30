# Proofs of concept

AGENTS.md: research, then PoC in `pocs/NN-name/`, then build. Each PoC has a run script and a README with the result. No Kellerkind feature code until its PoCs are done.

| Dir | Before | Question |
|---|---|---|
| `pocs/01-offline-replica/` | F01, F17, sync | Vite PWA + IndexedDB: reload offline, queue writes, replay when online against a stub Go `/sync`. |
| `pocs/02-qr-camera/` | F09, F10 | Phone camera decodes `{origin}/b/{code}` in dim light; fallback typed code. Library chosen here. |
| `pocs/03-barcode/` | F14 | EAN-13 from camera; BarcodeDetector vs zxing. |
| `pocs/04-photo-ingest/` | F13 | Capture, downscale to JPEG 1600 px, strip EXIF, store IndexedDB + PUT to Go, GET back. |
| `pocs/05-webauthn-setup/` | F02, F03 | Setup-link passkey create + discoverable login on HTTPS/localhost, Go WebAuthn, SQLite. |
| `pocs/06-off-lookup/` | F14 | Open Food Facts lookup for one EAN; timeout; cache; no HTML injection. |
| `pocs/07-plan-grid/` | F19 | Blocks on a CSS grid: touch drag and corner resize snap to cells, no overlap, no library. |

Pass criterion: README shows commands + decisive output or a screenshot path, and names the library versions. Then an ADR if more than one library was in play.
