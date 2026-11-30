# F14 — Product barcode

Phase: 4. Depends: F11. PoC: `03-barcode`, `06-off-lookup`. ADR [0009](../../adr/0009-rich-items.md).

## Requirements

- F14-01 On add/edit item: scan EAN-8/13 or UPC-A, or type digits. The scanner opens in its own modal above the item sheet and closes after a hit.
- F14-02 Online: `GET /api/lookup/barcode/{code}` proxies Open Food Facts. Fill `name` and `product_name` if empty; never overwrite a user-edited name without confirm.
- F14-03 Offline: store barcode, name stays what the user typed; lookup later once.
- F14-04 Timeout 3s; 404 → "Nicht gefunden, Namen selbst eintragen".
- F14-05 OFF fields are text; never rendered as HTML.
- F14-06 Server caches lookup 30 days by barcode (SQLite, survives restart); not-found is cached 24 h, other upstream errors are retried no sooner than once a minute per barcode.
- F14-07 The proxy calls Open Food Facts v3 with a custom User-Agent and a 3 s deadline, and limits outbound requests to 10/min per instance (OFF allows 15/min/IP). The upstream is configured with `OFF_BASE_URL` (default `https://world.openfoodfacts.org`); tests use a local `httptest` server and never call the live API.
- F14-08 Response is `{ "barcode", "product_name", "brand", "quantity" }`; `404 not_found` for unknown codes, `400 invalid` for malformed codes, `503 upstream_unavailable` for timeout, 5xx, malformed upstream data or local quota rejection.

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

## Implementation note

The lookup is capped at 3 s in the client. A typed or decoded barcode is stored even when the lookup fails; an existing user-edited name is only replaced after an explicit confirm.
