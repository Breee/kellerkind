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
| POST | `/api/codes/batch` | `{ count: 1–104 }` → unused codes (print sheet) |

## KK-API-04 — QR landing

`GET /b/{code}` is not under `/api`. It serves the SPA. The SPA route:

- online + known code → box page
- online + unused code → "Create box" (member)
- online + unknown → "Not a Kellerkind label"
- offline + replica has it → box page
- offline + unknown → "No network, this code is not on this device yet"

## KK-API-05 — Versioning

No /v1 prefix in v1. Breaking change = new path or a `409` with `error: "app_version"` when `X-Kellerkind-Client` is older than the server requires. SPA sends the git version header.

## KK-API-06 — CLI (not HTTP)

`kellerkind` binary:

```
kellerkind serve
kellerkind user create --username bree --role admin   # prints setup URL
kellerkind user setup-link --username bree
kellerkind backup > backup.sqlite
```

First boot with empty DB: if env `BOOTSTRAP_ADMIN=bree`, create that user and log the setup URL once.
