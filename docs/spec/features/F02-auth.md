# F02 — Login, passkeys, TOTP, sessions

Phase: 2. PoC: `05-webauthn-setup`. [security.md](../security.md), [api.md](../api.md) KK-API-01, ADR [0006](../../adr/0006-auth-copied-from-wedwise.md), [0011](../../adr/0011-cellar-sessions.md).

## Summary

No public sign-up. Passkey-first login. Password optional. TOTP optional or required per role. Long-lived server sessions.

## Requirements

- F02-01 Login page: the user name and password form is always shown, with "Anmelden" / "Sign in" as the main button. Below it, after "oder" / "or", "Mit Passkey anmelden" / "Sign in with passkey" if the browser supports passkeys. No passkey prompt opens by itself; saved passkeys are offered in the user name field where the browser supports it.
- F02-02 `POST /api/login` with username+password. If TOTP is confirmed or the role is in `REQUIRE_TWO_FACTOR`, respond `401` `{error:"totp_required"}` and accept a follow-up with `totp` only. TOTP is the **only** second step after a password; a passkey is not offered as a second step.
- F02-03 Discoverable passkey: begin/finish. No user id or `allowCredentials` in the options; user verification required on both sides. The server resolves the account from the assertion's opaque user handle. Fixed shapes: [api.md](../api.md) KK-API-08.
- F02-03a Setup by passkey consumes the one-time setup link in the same transaction as the credential insert; a replay is `409 conflict`. Adding/removing passkeys and listing them are authenticated routes under `/api/me/passkey*`.
- F02-03b `has_password`, `has_totp` and `has_passkey` in `GET /api/me` report the enrolled methods;
  `passkeys_available` is false when `BASE_URL` uses an IP host (then the passkey routes answer
  `409 invalid` and the UI hides its buttons). `localhost` stays supported.
- F02-03c A discoverable passkey requires user verification and is a complete login by itself:
  one step, no password and no TOTP prompt. It satisfies `REQUIRE_TWO_FACTOR`.
- F02-03d The second step after a password is TOTP only — never a WebAuthn key.
- F02-04 Cookie session as KK-SEC-03. Defaults 90d / 30d idle.
- F02-05 Logout deletes the session.
- F02-06 Lockout KK-SEC-06. Same message for unknown user and bad password.
- F02-07 Origin check KK-SEC-07.
- F02-08 After password login without a passkey: conditional create or one "Create a passkey" offer (not a blocker).
- F02-09 `GET /api/me` for the SPA guard.

## Offline

Login does not work. Existing session + replica: app works until idle/max age.

## Edge cases

- Passkey-only user (no password): password form returns invalid credentials; passkey works.
- Clock: WebAuthn on localhost without HTTPS fails — only localhost and https.

## GOOD

A member signs in with a passkey in one tap on a phone; a stolen password without TOTP (if required) is not enough.

## DONE

- [ ] Login + logout Playwright
- [ ] Passkey register via setup (F03) then login
- [ ] TOTP required path unit-tested
- [ ] Lockout unit-tested
- [ ] Cookie `__Host-` on HTTPS config test
