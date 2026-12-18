# F14 — Product barcode

Phase: 4. Depends: F11. PoC: `03-barcode`, `06-off-lookup`. ADR [0009](../../adr/0009-rich-items.md).

## Requirements

- F14-01 Adding by barcode is part of the add sheet ([F20](F20-item-types.md)). On edit, "Barcode scannen" opens the scanner in its own modal above the item sheet; it closes after a hit. Digits can be typed, "Produkt suchen" looks the code up.
- F14-02 Online: `GET /api/lookup/barcode/{code}` proxies Open Food Facts. Fill `name` and `product_name` if empty; never overwrite a user-edited name without confirm.
- F14-03 Offline: store barcode, name stays what the user typed; lookup later once.
- F14-04 Timeout 3s; 404 → "Nicht gefunden, Namen selbst eintragen".
- F14-05 OFF fields are text; never rendered as HTML.
- F14-06 Server caches lookup 30 days by barcode (SQLite, survives restart); not-found is cached 24 h, other upstream errors are retried no sooner than once a minute per barcode.
- F14-07 The proxy calls Open Food Facts v3 with a custom User-Agent and a 3 s deadline, and limits outbound requests to 10/min per instance (OFF allows 15/min/IP). The upstream is configured with `OFF_BASE_URL` (default `https://world.openfoodfacts.org`); tests use a local `httptest` server and never call the live API.
- F14-08 Response is `{ "barcode", "product_name", "brand", "quantity" }`; `404 not_found` for unknown codes, `400 invalid` for malformed codes, `503 upstream_unavailable` for timeout, 5xx or malformed upstream data, and `503 rate_limited` with `Retry-After` for local quota rejection.
- F14-09 Auto-name: an item with a valid barcode and an empty name is always saved with `name = barcode` (no option). An item whose name equals its barcode is "name pending": lists show "Name folgt …". Every device first looks in the household's own items ([F20-09](F20-item-types.md)), offline too; any online device then looks the rest up (one after another, stop on upstream error, retry no sooner than 60 s; not-found is not retried in that session) and writes `name` and `product_name`. A name the user typed is never touched, because it does not equal the barcode. Not found → the barcode stays as the name until the user edits it.
- F14-10 Removed: the separate scan mode. The add sheet is the continuous mode (F20-04).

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
- [x] Add sheet adds an item from the fake camera

## Implementation note

The lookup is capped at 3 s in the client. A typed or decoded barcode is stored even when the lookup fails; an existing user-edited name is only replaced after an explicit confirm.
