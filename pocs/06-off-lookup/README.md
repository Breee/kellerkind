# PoC 06 — Open Food Facts barcode lookup (API v3)

## Question

Can a Go proxy `GET /api/lookup/barcode/{code}` query Open Food Facts for one EAN with a
3 s timeout, cache results, and return only safe plain text — **on the current, non-deprecated
API**?

**Verdict: YES.** Migrated from v2 to v3; all unit tests pass and a real v3 network call
returns the expected product. Output is inert only if the client renders it as text (below).

## Research (done before writing code)

Sources read:

- API introduction — <https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/>
  - API versions: **v3 (latest v3.6) is current and recommended for all new integrations;
    v2 is deprecated but still supported for backward compatibility.**
  - Rate limits: **15 req/min/IP** for read product queries (`GET /api/v*/product`),
    10 req/min/IP for search. Global rate-limit excess returns HTTP 503.
  - User-Agent: "always use a custom User-Agent", format
    `AppName/Version (ContactEmail)`. Read operations need no auth beyond that.
- **v3 Get Product Data** — <https://openfoodfacts.github.io/documentation/docs/Product-Opener/v3/products/get-api-v3-product-code>
  - `GET /api/v3/product/{code}`, `fields` query parameter, responses 200 / 302 / 404.
  - `status` is a **string**: `"success"`, `"success_with_warnings"`,
    `"success_with_errors"`, `"failure"`; a `result` object carries
    `{"id":"product_found"}` or `{"id":"product_not_found"}`.
- v3 OpenAPI source — <https://github.com/openfoodfacts/openfoodfacts-server/blob/main/docs/api/ref/api-v3.yaml>
  and reference page <https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/ref-v3/>
- Change log (what changed in v3) — <https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/ref-api-and-product-schema-change-log>:
  "All v3 responses ... follow the same structure to indicate status (success or failure),
  errors and warnings."

Live verification (custom User-Agent, 2026-11-29):

- `GET /api/v3/product/3017620422003.json?fields=product_name,product_name_de,brands,quantity`
  → `{"code":"3017620422003","errors":[],"product":{"brands":"Ferrero, Nutella",...},"result":{"id":"product_found",...},"status":"success","warnings":[]}`
- `GET /api/v3/product/4006040197219.json?fields=...` → **HTTP 404** with
  `{"status":"failure","result":{"id":"product_not_found",...},"errors":[{"message":{"id":"product_not_found"}}],...}`.

The client maps HTTP 404, `status:"failure"`, and `result.id:"product_not_found"` to
`ErrNotFound`; accepts the three `success*` statuses; treats other statuses as errors.
The EAN from the original task (`4006040197219`) is genuinely not in OFF, so the live test
uses the known Nutella EAN `3017620422003`.

## Versions / dependencies

- Go 1.26.3 (`go version go1.26.3 linux/amd64`).
- Module `github.com/Breee/kellerkind/pocs/06-off-lookup`, **stdlib only** (`go.mod` has no requires).
- No external test libraries.

## Layout

| Path | Purpose |
|---|---|
| `off/off.go` | Copyable, dependency-free v3 client (`off.Lookup`, cache, sanitising) |
| `off/off_test.go` | httptest unit tests + opt-in live test |
| `cmd/proxy/main.go` | HTTP proxy on `127.0.0.1:8767`, `GET /api/lookup/barcode/{code}` |
| `cmd/proxy/main_test.go` | Proxy response tests (Content-Type, inert JSON, status codes) |
| `run.sh` | build + test; runs live test only when `OFF_LIVE=1` |

## How to run

```sh
cd pocs/06-off-lookup
./run.sh                  # build + all offline tests
OFF_LIVE=1 ./run.sh       # also performs one real v3 HTTP call
OFF_LIVE=1 go test -run '^TestLive$' -v ./off
go run ./cmd/proxy        # then: curl 'http://127.0.0.1:8767/api/lookup/barcode/3017620422003'
```

## Decisive output (real run, 2026-11-29, after v3 migration)

`OFF_LIVE=1 go test -count=1 -v ./...` — decisive lines:

```
    main_test.go:42: proxy: Content-Type=application/json; charset=utf-8 body={"name":"\u003cscript\u003ealert(1)\u003c/script\u003e","brand":"B","quantity":"Q"}
--- PASS: TestLookupHandlerEmitsInertJSON (0.00s)
    off_test.go:55: found: {Name:Nutella Brand:Ferrero, Nutella Quantity:400 g e}; UA="Kellerkind/0.1 (https://github.com/Breee/kellerkind)" fields="product_name,product_name_de,brands,quantity"
--- PASS: TestFound (0.00s)
--- PASS: TestNotFound (0.00s)  [http404 + status failure + result product_not_found]
    off_test.go:108: timeout returned after 3.00065569s with error Get "http://127.0.0.1:36349/api/v3/product/3017620422003.json?fields=product_name,product_name_de,brands,quantity": context deadline exceeded
--- PASS: TestTimeout (3.00s)
    off_test.go:128: 5xx: off: upstream status 503; upstream calls after 2 lookups = 1
--- PASS: TestServerErrorAndRetryThrottle (0.00s)
    off_test.go:153: cache hit: upstream calls found=1 missing=1
--- PASS: TestCacheHitAndNegativeCache (0.00s)
--- PASS: TestInvalidBarcode (0.00s)  [invalid codes cause zero upstream calls]
    off_test.go:222: sanitised len=200, control chars removed; JSON={"name":"\u003cscript\u003ealert('x')\u003c/script\u003e","brand":"","quantity":""}
--- PASS: TestSanitisingAndMarkup (0.00s)
    off_test.go:233: LIVE EAN 3017620422003 -> name="Nutella" brand="Ferrero, Nutella" quantity="400 g e"
--- PASS: TestLive (0.08s)
ok  	github.com/Breee/kellerkind/pocs/06-off-lookup/off  3.094s
ok  	github.com/Breee/kellerkind/pocs/06-off-lookup/cmd/proxy  0.010s
```

`OFF_LIVE=1 ./run.sh` exit code: `0` (live line: `LIVE EAN 3017620422003 -> name="Nutella" ...`).

## Findings for the real app

- Copy `off/off.go` unchanged; it has zero dependencies and one export surface
  (`Lookup`, `Client`, `Product`, `Cache`, `ErrNotFound`, `ErrInvalidBarcode`).
- **Endpoint is `/api/v3/product/{code}.json?fields=...`** (the `.json` suffix was verified
  live; the documented route `/api/v3/product/{code}` also works). No v2 calls remain.
- Cache policy: success 30 days, not-found 24 h (negative), other errors one try per
  barcode per minute. All in-memory — restart loses the cache.
- 3 s deadline via `context.WithTimeout`; the caller's earlier deadline still wins.
- Barcode validation is strict: exactly 8, 12 or 13 ASCII digits, before any request.
- User-Agent is exactly `Kellerkind/0.1 (https://github.com/Breee/kellerkind)`.
- **Safe output means text, not HTML.** The proxy sends JSON with
  `Content-Type: application/json`; Go's `encoding/json` escapes `<` as `\u003c`.
  The renderer must insert the value with `textContent` (or equivalent), never
  `innerHTML`/`v-html`. Escaping for the destination context is the renderer's job.
- `clean()` strips all Unicode control characters and caps each field at 200 code
  points. Markup characters are deliberately preserved in the JSON string.
- OFF asks app authors to fill in their API usage form; do that before shipping.

## Limits / failures (honest)

- API v3 is under active development; the changelog warns its schema may change
  frequently. Pin/monitor the version if the real app needs long-term stability
  (e.g. `/api/v3.6/...`), and keep the status-shape parsing under test.
- Only the three requested fields are read; `product_name_de` is used as a fallback
  when `product_name` is empty. No images, nutrition, locale (`cc`/`lc`), or
  `product_type` support (302 redirects are followed by `net/http`).
- In-memory cache only, no persistence, no single-flight de-duplication: concurrent
  lookups of the same new barcode can each hit upstream (still far below 15 req/min for
  one device).
- Negative caching of not-found for 24 h means a product added to OFF in that window is
  not seen until expiry; deliberate to stay well under the rate limit.
- Transient errors retry after 1 minute, but there is no exponential backoff or jitter.
- No write operations or authentication.
- The live test is opt-in (`OFF_LIVE=1`) because it depends on network access and OFF
  uptime; it is not part of the default `./run.sh` test run.
- OFF data is user-contributed and can be wrong/incomplete; the proxy does not validate
  semantics, only shape and length.
