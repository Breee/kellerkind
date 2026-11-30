# F14 — Product barcode

Phase: 4. Depends: F11. PoC: `03-barcode`, `06-off-lookup`. ADR [0009](../../adr/0009-rich-items.md).

## Requirements

- F14-01 On add item a switch at the top of the sheet chooses "Scan" or "Enter manually"; the device remembers the last choice (first time: Scan). Scan shows the running barcode scanner (compact, above the form), and the form below stays usable. Enter manually shows no scanner, no barcode field, no barcode buttons and no auto-name option, starts no camera, and puts the cursor in the name field; a barcode can be added later by editing the item. After a hit the scanner closes and the barcode is filled in. On edit, and to scan again, "Barcode scannen" opens the scanner in its own modal above the item sheet; it closes after a hit. Digits can be typed.
- F14-02 Online: `GET /api/lookup/barcode/{code}` proxies Open Food Facts. Fill `name` and `product_name` if empty; never overwrite a user-edited name without confirm.
- F14-03 Offline: store barcode, name stays what the user typed; lookup later once.
- F14-04 Timeout 3s; 404 → "Nicht gefunden, Namen selbst eintragen".
- F14-05 OFF fields are text; never rendered as HTML.
- F14-06 Server caches lookup 30 days by barcode (SQLite, survives restart); not-found is cached 24 h, other upstream errors are retried no sooner than once a minute per barcode.
- F14-07 The proxy calls Open Food Facts v3 with a custom User-Agent and a 3 s deadline, and limits outbound requests to 10/min per instance (OFF allows 15/min/IP). The upstream is configured with `OFF_BASE_URL` (default `https://world.openfoodfacts.org`); tests use a local `httptest` server and never call the live API.
- F14-08 Response is `{ "barcode", "product_name", "brand", "quantity" }`; `404 not_found` for unknown codes, `400 invalid` for malformed codes, `503 upstream_unavailable` for timeout, 5xx, malformed upstream data or local quota rejection.
- F14-09 Auto-name: option "Automatisch benennen" in the item sheet (remembered per device, default on). With it an item with a valid barcode and an empty name is saved with `name = barcode`. An item whose name equals its barcode is "name pending": lists show "Name folgt …". Any online device looks pending items up (one after another, stop on upstream error, retry no sooner than 60 s; not-found is not retried in that session) and writes `name` and `product_name`. A name the user typed is never touched, because it does not equal the barcode. Not found → the barcode stays as the name until the user edits it.
- F14-10 Scan mode: button on the box page opens a modal with the barcode scanner that stays on. Each decoded barcode adds an item (quantity 1, `pcs`, name pending); a barcode that already is an item in this box raises its quantity by 1. The same barcode counts again only after 3 s. The modal lists what was scanned with the current quantity. The camera stops 60 s after the last hit.

## Offline

Scan of the barcode still works (on-device decode). Lookup does not.

## Edge cases

- Two items may share a barcode (two bottles).
- OFF rate limit / 5xx: same as 404 for the user, log on the server, no retry storm (one try per barcode per minute).

## GOOD

Scan the oat milk, name appears, quantity 1, done.

## DONE

- [x] Mock OFF in tests: name filled
- [x] User-edited name not overwritten
- [x] Fake camera decodes a real EAN-13 in the app
- [x] Auto-name: saved offline without a name, filled after reconnect
- [x] Scan mode adds an item from the fake camera

## Implementation note

The lookup is capped at 3 s in the client. A typed or decoded barcode is stored even when the lookup fails; an existing user-edited name is only replaced after an explicit confirm.
