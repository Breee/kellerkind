# Security and auth

Behaviour copied from Wedwise (setup links, passkeys, TOTP, sessions, Origin check). Differences: roles, session lifetime ([ADR 0011](../adr/0011-cellar-sessions.md)), no guest accounts, no device-code login. ADR [0006](../adr/0006-auth-copied-from-wedwise.md). Features [F02](features/F02-auth.md), [F03](features/F03-users.md), [F05](features/F05-account.md).

## KK-SEC-01 — No public sign-up

Admins create users. Creating a user returns a **setup link** (7 days, one-time). A new link is also the password reset. Only `sha256(token)` is stored. Using a link signs the person in, except when a password is set on an account that still needs a second factor. The response reports `two_factor_setup_required` (as `/api/me` does); while it is true the session reaches only account endpoints until a factor is enrolled.

Setup page offers:

1. Choose password (argon2id)
2. "Set up with a passkey" — WebAuthn create with user verification, no password

Passkey-only accounts have `password_hash` null. They sign in with "Sign in with passkey" only.

## KK-SEC-02 — Login page

Order:

1. Passkey first (discoverable, conditional UI if the browser has it)
2. Username + password one tap away
3. If TOTP or `REQUIRE_TWO_FACTOR` for the role: second step (TOTP or a security key used as *second* factor)

After password login without a passkey: ask the browser to create one (conditional create) or show "Create a passkey" once.

WebAuthn RP id = host of `BASE_URL`. Needs HTTPS or localhost.

## KK-SEC-03 — Sessions

- Server-side session, cookie. Over HTTPS: `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`.
- Max age default 90 days, idle 30 days ([ADR 0011](../adr/0011-cellar-sessions.md)).
- Account page lists sessions (user agent + last seen) and can revoke one or all others.
- Password change, TOTP change, setup-link redeem: all other sessions die; current device gets a fresh one.

## KK-SEC-04 — TOTP

- Optional per user under Account. Secret encrypted with `DATA_KEY`. Recovery codes hashed, shown once.
- Admin can reset another user's TOTP.
- `REQUIRE_TWO_FACTOR` (roles): those users only reach Account until a passkey or TOTP exists.

Passkeys are a *sign-in method*, not a second step, unless the user also enabled TOTP or the role requires 2FA — then password is followed by TOTP or a key. A confirmation code stays usable once for the first login; any further use in the same 30-second step is rejected.

## KK-SEC-05 — Roles

| | member | admin |
|---|---|---|
| Inventory CRUD, scan, print, photos | yes | yes |
| Own account, own passkeys/TOTP | yes | yes |
| Users, setup links, deactivate, reset TOTP | no | yes |
| Instance name / default locale | no | yes |
| Delete last admin | no | no |

## KK-SEC-06 — Lockout

- 10 failed password or TOTP tries / user / 15 min → 15 min lock.
- Same bound per IP on login and setup.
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
| XSS in SPA | CSP (default-src self, img self/blob, connect BASE_URL + Open Food Facts). |
| Sync conflict / lost update | LWW, toast. No silent drop of the queue. |
| Open Food Facts supply | Names are hints; user can edit. No HTML from OFF rendered as markup. |

CLI device-code login is a non-goal ([README](README.md#non-goals-v1)).
