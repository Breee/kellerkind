# Security and auth

Behaviour copied from Wedwise (setup links, passkeys, TOTP, sessions, Origin check). Differences: roles, session lifetime ([ADR 0011](../adr/0011-cellar-sessions.md)), no guest accounts. Device-code CLI login and bearer tokens: [ADR 0027](../adr/0027-device-login-and-mcp.md) (KK-API-09). ADR [0006](../adr/0006-auth-copied-from-wedwise.md). Features [F02](features/F02-auth.md), [F03](features/F03-users.md), [F05](features/F05-account.md).

## KK-SEC-01 — No public sign-up

Admins create users. Creating a user returns a **setup link** (7 days, one-time). A new link is also the password reset. Only `sha256(token)` is stored. Using a link always signs the person in. If a password was set and the role requires two-factor, the response reports `two_factor_setup_required: true` (as `/api/me` does): the new session lands on Account and reaches only `/api/me*` and logout until TOTP or a passkey is enrolled. The user is not redirected to login.

Setup page offers:

1. Choose password (argon2id)
2. "Set up with a passkey" — WebAuthn create with user verification, no password

Passkey-only accounts have `password_hash` null. They sign in with "Sign in with passkey" only.

## KK-SEC-02 — Login page

Order:

1. Passkey first (discoverable, conditional UI if the browser has it)
2. Username + password one tap away
3. If TOTP is confirmed or `REQUIRE_TWO_FACTOR` for the role: second step with **TOTP only**. A passkey is a complete login by itself (user verification required), never a second step after a password.

After password login without a passkey: ask the browser to create one (conditional create) or show "Create a passkey" once.

WebAuthn RP id = host of `BASE_URL` (no port); RP origin = full `BASE_URL` including a non-default port. Needs HTTPS or localhost. Registration requires a resident key and user verification; discoverable login sends no user id and `allowCredentials`, and the server checks the UV flag before signing in. See [api.md](api.md) KK-API-08 for the fixed wire shapes.

## KK-SEC-03 — Sessions

- Server-side session, cookie. Over HTTPS: `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`.
- Max age default 90 days, idle 30 days ([ADR 0011](../adr/0011-cellar-sessions.md)).
- Account page lists sessions (user agent + last seen) and can revoke one or all others.
- Password change, TOTP change, setup-link redeem: all other sessions die; current device gets a fresh one.

## KK-SEC-04 — TOTP

- Optional per user under Account. Secret encrypted with `DATA_KEY`. Recovery codes hashed, shown once.
- Admin can reset another user's TOTP.
- `REQUIRE_TWO_FACTOR` (roles): those users only reach Account until a passkey or TOTP exists.

Passkeys are a *sign-in method only*, never a second step: the second step after a password is TOTP only. A discoverable passkey with user verification is a complete two-factor sign-in and never prompts for TOTP. A confirmation code stays usable once for the first login; any further use in the same 30-second step is rejected.

## KK-SEC-10 — Passkey storage and ceremony state

- Each account has a stable opaque random `user_handle`. The credential's whole JSON is stored (public key, flags, sign count, AAGUID, clone warning) plus a queryable `credential_id`, the RP id it belongs to and `last_used_at`. The credential row is written back after every successful assertion so sign count and UV state cannot roll back.
- Ceremony `SessionData` lives server-side under an opaque id, is single-use (kind-checked: register vs login), expires after 5 minutes, and is never put in a client-writable cookie.
- Setup by passkey inserts the credential and consumes the one-time setup token in one transaction and creates the session immediately after commit; replay of a consumed link is `409 conflict`.
- The unauthenticated passkey begin/finish routes and the setup passkey routes share the login rate limit and lockout, and answer failed assertions with the same uniform `401 unauthorized` as a bad password.
- Deleting the last passkey is refused with `409 conflict` when the account has no password and no TOTP, so a user cannot lock themselves out.
- The WebAuthn RP ID is the host of `BASE_URL` and must be a domain string, not an IP address
  (WebAuthn §5.4.2 / go-webauthn validation). With an IP host the server starts anyway, reports
  `passkeys_available: false`, and every passkey route answers `409 invalid`. `localhost` is allowed.

## KK-SEC-05 — Roles

| | member | admin |
|---|---|---|
| Inventory CRUD, scan, print, photos | yes | yes |
| Own account, own passkeys/TOTP | yes | yes |
| Users, setup links, deactivate, reset TOTP | no | yes |
| Instance name / default locale | no | yes |
| Delete last admin | no | no |

The store refuses to delete, deactivate or demote the last admin in the same SQL statement as the write.

## KK-SEC-06 — Lockout

- 10 failed password or TOTP tries / user / 15 min → 15 min lock.
- Same bound per IP on login and setup.
- If the shared limit store fails, the request is rejected (fail closed).
- Uniform error "Invalid credentials" (no user enumeration on login). Setup token errors may say invalid/expired.

## KK-SEC-07 — CSRF and origins

State-changing `/api/*` with a session cookie: `Origin` must equal `BASE_URL`. No extra CSRF token.

## KK-SEC-08 — Photos

Authenticated GET. No public `/photos`. The client strips EXIF and downsizes to 1600 px longest side before upload (PoC 04); the server stores the uploaded bytes unchanged and refuses JPEGs with an EXIF APP1 segment, longer sides above 1600 px, or that do not decode (`400 invalid`). No re-encoding, no SVG/GIF.

## KK-SEC-09 — Threats (v1 handling)

| Path | Handling |
|---|---|
| Stolen phone with unlocked PWA | Accept for v1 (no replica encryption). Mitigate: session idle 30d, revoke sessions from another device. Caveat when implemented. |
| Stolen setup link | 7 day TTL, one-time, hash stored. |
| XSS in SPA | CSP (default-src self, script-src self + `wasm-unsafe-eval` for the scanner, [ADR 0014](../adr/0014-csp-wasm-unsafe-eval.md); img self/blob, connect BASE_URL + Open Food Facts). |
| Sync conflict / lost update | LWW, toast. No silent drop of the queue. |
| Open Food Facts supply | Names are hints; user can edit. No HTML from OFF rendered as markup. |

Device-code CLI login is covered by KK-API-09 and [ADR 0027](../adr/0027-device-login-and-mcp.md). Bearer tokens are sessions with `kind = 'device'`, 24 h lifetime, stored as `sha256(token)`, revocable in Account.
