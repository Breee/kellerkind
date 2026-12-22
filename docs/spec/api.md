# HTTP API

Base: `{BASE_URL}/api`. JSON UTF-8. Cookie session. CSRF: reject cookie-auth state-changing requests whose `Origin` is not `BASE_URL` (Wedwise).

Errors: `{ "error": "<code>", "message": "<human, locale of Accept-Language>" }` with 4xx/5xx. Codes are stable: `unauthorized`, `forbidden`, `not_found`, `invalid`, `conflict`, `rate_limited`, `offline_not_supported`.

Auth endpoints: [security.md](security.md). Sync: [sync.md](sync.md). Features name the rest.

## KK-API-01 — Unauthenticated

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | `{ "ok": true, "version": "..." }` |
| GET | `/api/setup/{token}` | setup page info (display name, locale) |
| POST | `/api/setup/{token}` | set password, start session |
| POST | `/api/setup/{token}/passkey/begin` | WebAuthn create |
| POST | `/api/setup/{token}/passkey` | finish passkey, start session |
| POST | `/api/login` | username + password (+ totp) |
| POST | `/api/passkey/begin` | discoverable passkey |
| POST | `/api/passkey` | finish passkey login |
| POST | `/api/logout` | |

Rate limit login and setup by IP: 10 / 15 min, lock user 15 min after 10 failures ([security.md](security.md)).

## KK-API-02 — Session (`member` or `admin`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/me` | identity, role, locale, 2fa flags |
| PUT | `/api/me/password` | current password required; ends other sessions |
| PUT | `/api/me/locale` | `de` \| `en` |
| GET | `/api/me/sessions` | list devices |
| DELETE | `/api/me/sessions/{id}` | |
| DELETE | `/api/me/sessions` | others |
| POST | `/api/me/passkey/begin` | add passkey |
| POST | `/api/me/passkey` | |
| DELETE | `/api/me/passkey/{id}` | |
| POST | `/api/me/totp` | begin |
| POST | `/api/me/totp/confirm` | returns recovery codes once |
| POST | `/api/me/totp/disable` | password or recovery |
| GET | `/api/sync/snapshot` | |
| GET | `/api/sync/pull?cursor=` | |
| POST | `/api/sync/push` | |
| PUT | `/api/photos/{sha256}` | body JPEG, max 8 MB |
| GET | `/api/photos/{sha256}` | |
| GET | `/api/lookup/barcode/{code}` | Open Food Facts proxy |

Inventory writes from the SPA go through sync, not through per-entity CRUD, so the replica stays the single writer path.

## KK-API-03 — Admin

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/users` | |
| POST | `/api/users` | `{ username, display_name, role }` → `{ setup_url }` |
| POST | `/api/users/{id}/setup-link` | new link, old ones die |
| PUT | `/api/users/{id}/active` | |
| PUT | `/api/users/{id}/role` | not for last admin |
| DELETE | `/api/users/{id}` | |
| POST | `/api/users/{id}/totp/reset` | |
| PUT | `/api/instance` | household_name, default_locale |
| POST | `/api/codes/batch` | `{ count: 1–104, locale? }` → unused codes (print sheet) |

## KK-API-04 — QR landing

`GET /b/{code}` is not under `/api`. It serves the SPA. The SPA route:

- known code → box page
- unused or valid unknown code → "Create box" with that exact code (member), online or offline
- malformed or unrelated code → "Not a Kellerkind label"

## KK-API-05 — Versioning

No /v1 prefix in v1. Breaking change = new path or a `409` with `error: "app_version"` when `X-Kellerkind-Client` is older than the server requires. SPA sends the git version header.

## KK-API-08 — OpenAPI document and Swagger UI

The API is described in `internal/apidocs/openapi.yaml` (OpenAPI 3.0). The binary serves it at `GET /api/openapi.yaml` and Swagger UI at `GET /api/docs`. Swagger UI assets (swagger-ui-dist 5.36.0, Apache-2.0) are embedded: no CDN. Both are unauthenticated and contain no data.

A Go test fails when a route registered under `/api` has no matching method and path in the document, so the document cannot fall behind the code. Decision: [ADR 0026](../adr/0026-openapi-swagger-embedded.md).

## KK-API-06 — CLI (not HTTP)

`kellerkind` binary:

```
kellerkind serve
kellerkind user create --username bree --role admin   # prints setup URL
kellerkind user setup-link --username bree
kellerkind backup > backup.sqlite
```

First boot with empty DB: if env `BOOTSTRAP_ADMIN=bree`, create that user and log the setup URL once.

## KK-API-07 — Concrete v1 shapes (backend)

All JSON field names are `snake_case`. Errors are flat: `{ "error": "<code>", "message": "..." }`.
Codes in v1: `unauthorized`, `forbidden`, `not_found`, `invalid`, `conflict`, `rate_limited`,
`offline_not_supported`, `totp_required`, `app_version`, `two_factor_setup_required`,
`upstream_unavailable`, `internal_error`.
A failed login always answers `401` with `error: "unauthorized"` and `message: "Invalid credentials"`;
`totp_required` is the only different login error.

Implemented routes:

| Method | Path | Answer |
|---|---|---|
| GET | `/api/health` | `{ "ok": true, "version": "dev", "default_locale": "de", "passkeys_available": bool }` — unauthenticated; locale is the instance default, not the account locale; `passkeys_available` is false when `BASE_URL` has an IP host |
| GET | `/api/me` | `{ "authenticated": bool, "id", "username", "display_name", "role", "locale", "permissions": [...], "has_password": bool, "has_totp": bool, "has_passkey": bool, "passkeys_available": bool, "two_factor_setup_required": bool }` (unauthenticated: `authenticated: false`, empty permissions, `passkeys_available` reflects the server) |
| POST | `/api/login` | same shape as `/api/me`, plus `{ "totp": "<6 digits>" }` on follow-up when `totp_required`. The only second step after a password is TOTP; a passkey is a complete login by itself and is never offered as a second step |
| POST | `/api/logout` | `{ "success": true }` |
| GET | `/api/setup/{token}` | `{ "username", "display_name", "locale", "valid": true }` |
| POST | `/api/setup/{token}` | request `{ "password" }` (min 10) → `{ "signed_in": true, "two_factor_setup_required": bool }` |
| GET | `/api/me/sessions` | `{ "sessions": [{ "id", "user_agent", "created_at", "last_seen_at", "expires_at", "current": bool }] }` |
| PUT | `/api/me/password` | `{ "current_password", "new_password" }` → `204` (`current`/`password` aliases accepted) |
| PUT | `/api/me/locale` | `{ "locale": "de" \| "en" }` → `204` |
| POST | `/api/me/totp` | `{ "secret", "url" }` |
| POST | `/api/me/totp/confirm` | `{ "code" }` → `{ "recovery_codes": [8 strings] }` |
| POST | `/api/me/totp/disable` | `{ "code" }` → `204` |
| GET | `/api/instance` | `{ "household_name", "default_locale", "sync_cut" }` |
| PUT | `/api/instance` | `{ "household_name"?, "default_locale"? }` → same shape as GET; `sync_cut` is server-managed and not writable (strict decode rejects unknown fields) |
| GET | `/api/users` | `{ "users": [{ "id", "username", "display_name", "role", "active", "locale", "created_at", "last_seen_at", "totp" }] }` |
| POST | `/api/users` | `{ "username", "display_name", "role" }` → `201 { "id", "setup_url" }` |
| POST | `/api/users/{id}/setup-link` | `{ "setup_url" }`; older links die |
| DELETE | `/api/me/sessions/{id}` and `DELETE /api/me/sessions` | `204` |
| POST | `/api/users/{id}/totp/reset` | `204` |
| POST | `/api/codes/batch` | `{ "count": 1–104, "locale": "de" }` → `201 { "codes": ["IGEL-BIRNE-427", ...] }` |
| GET | `/b/{code}`, SPA fallback | HTML |

Setup URLs are browser URLs `{BASE_URL}/setup/{token}`; the API path is `{BASE_URL}/api/setup/{token}`.
`GET /api/photos/{sha256}` returns the JPEG with `Cache-Control: private, max-age=31536000, immutable`;
`PUT` answers `204` and accepts at most 8 MB, sha256 of body must match the path. The body must be a decodable JPEG with no EXIF APP1 segment and longest side ≤ 1600 px, otherwise `400 invalid`; the client strips and downsizes before upload (PoC 04) and the server stores the bytes unchanged.
`X-Kellerkind-Client` is mandatory on `/api/sync/*` and a differing major version is refused with `409 app_version`; health, auth, user and admin routes are unaffected.

## KK-API-09 — Device-code login and MCP

Decided in [ADR 0027](../adr/0027-device-login-and-mcp.md). Wire shapes:

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/device` | none | `{ "name" }` → `{ "deviceCode", "userCode", "verificationUrl", "interval": 2, "expiresIn": 600 }` |
| POST | `/api/auth/device/approve` | session | `{ "userCode" }` approves the request for the signed-in user |
| POST | `/api/auth/device/token` | none | `{ "deviceCode" }` → `202` pending, `429` slow down, `200 { "token", "expiresAt" }` once approved |
| DELETE | `/api/auth/device/token` | bearer | revokes the calling token |
| POST | `/api/mcp` | session or bearer | JSON-RPC 2.0: `initialize`, `ping`, `tools/list`, `tools/call` |

Rules:
- Device requests live 10 minutes; each device code is single-use after approval.
- Tokens are sessions with `kind = 'device'`, expire after 24 h, and are listed in `/api/me/sessions`.
- `Authorization: Bearer` is read only on the device-aware routes; cookies are ignored for bearer requests and CSRF Origin checks do not apply to them.
- `tools/list` offers only tools whose permission the caller has. A call to a missing tool returns a tool error, not a success.
- MCP write tools reuse the sync push validation path.

## KK-API-08 — Passkeys and barcode lookup (wire shapes)

These are the fixed v1 shapes. `options` is exactly the object `@simplewebauthn/browser` 14 takes as
`optionsJSON`: the **inner** `PublicKeyCredentialCreationOptions` / `PublicKeyCredentialRequestOptions`,
not the `go-webauthn` wrapper with a top-level `publicKey`. `credential` is the object returned by
`startRegistration` / `startAuthentication`: `{ id, rawId, response, type, clientExtensionResults? }`.

| Method | Path | Request | Answer |
|---|---|---|---|
| POST | `/api/setup/{token}/passkey/begin` | — | `{ "session_id": "<opaque>", "options": {…} }` |
| POST | `/api/setup/{token}/passkey` | `{ "session_id", "credential", "name"? }` | `{ "signed_in": true, "two_factor_setup_required": bool }` + session cookie |
| POST | `/api/passkey/begin` | — | `{ "session_id": "<opaque>", "options": {…} }` (no user id, no `allowCredentials`) |
| POST | `/api/passkey` | `{ "session_id", "credential" }` | same shape as `POST /api/login` success (identity object); a passkey login is a complete two-factor sign-in |
| POST | `/api/me/passkey/begin` | — | `{ "session_id": "<opaque>", "options": {…} }` |
| POST | `/api/me/passkey` | `{ "session_id", "credential", "name"? }` | `{ "id", "name", "created_at" }` |
| GET | `/api/me/passkeys` | — | `{ "passkeys": [{ "id", "name", "created_at", "last_used_at" }] }` |
| DELETE | `/api/me/passkey/{id}` | — | `204`; `409 conflict` if it is the last passkey and `password_hash` is null and TOTP is off |
| GET | `/api/lookup/barcode/{code}` | EAN-8/13 or UPC-A digits | `{ "barcode", "product_name", "brand", "quantity" }` |

Behavioural constraints:

- `session_id` is a server-side, single-use ceremony handle with a 5-minute TTL. A reused or
  mismatched handle is `400 invalid`; an invalid/expired setup token is `409 conflict` at both begin
  and finish. For setup the credential insert and token consumption are one transaction and the
  session is created immediately after commit; a replay of a consumed link is `409 conflict`.
- Registration uses `resident_key: "required"` and `user_verification: "required"`. Discoverable
  login has no user id and no `allowCredentials`, requires user verification, and the server also
  checks the assertion's UV flag before signing in. Credentials are keyed by a stable opaque user
  handle stored on the account; RP ID is the host of `BASE_URL` (no port) and RP origin is the full
  `BASE_URL` (including a non-default port).
- The two unauthenticated passkey routes and the two setup passkey routes share the login rate limit
  (10 requests / 15 min / IP). The unauthenticated passkey finish additionally checks the login
  lockout by IP and records failed assertions there. Failed assertions return the same
  `401 unauthorized` / "Invalid credentials" as a bad password; no user enumeration.
- `has_password` is true when `password_hash` is set; `has_passkey` is true when the account has at
  least one credential. A passkey satisfies `REQUIRE_TWO_FACTOR`: such a session is not gated by
  `two_factor_setup_required`.
- The second step after a password is **TOTP only** (`401 totp_required`, then `{ "totp": "..." }`).
  A discoverable passkey with user verification is a full sign-in by itself; it is not a second
  step and never triggers a TOTP prompt.
- If `BASE_URL` has a literal IP host, WebAuthn cannot be configured (the RP ID must be a domain).
  The server still starts: `passkeys_available` is `false` in `/api/health`, `/api/me` and login
  responses so the UI can hide passkey buttons, and every passkey route answers
  `409` with `error: "invalid"` and message "Passkeys need a host name; set BASE_URL to a domain or localhost."
  `localhost` and domains remain fully supported. See caveat C-01 in `ai-docs/caveats.md`.
- Redeeming a setup link with a password for an account whose role requires two-factor signs the
  user in; `two_factor_setup_required` is `true` and the session reaches only `/api/me*` and logout
  until TOTP or a passkey exists (F03-04).
- Barcode validation rejects anything but exactly 8, 12 or 13 ASCII digits with `400 invalid`.
  Unknown products answer `404 not_found`. Any upstream timeout, 5xx, malformed response or local
  outbound quota rejection answers `503` with `error: "upstream_unavailable"`. The proxy sends a
  custom User-Agent, waits at most 3 s, and caches success for 30 days / not-found for 24 h in
  SQLite; outbound requests are limited to 10 per minute per instance (below OFF's 15/min/IP).
