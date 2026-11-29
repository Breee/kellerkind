# F05 — Account

Phase: 2. Depends: F02. [security.md](../security.md).

## Requirements

- F05-01 `/more/account`: display name, username (read-only), locale, password change, passkeys, TOTP, sessions.
- F05-02 Password change: current + new (≥10). Ends other sessions.
- F05-03 Passkeys: list (name, added), add, delete. Cannot delete the last factor if password is null and TOTP is off.
- F05-04 TOTP: enable (QR + confirm), recovery codes shown once, disable with password or a recovery code.
- F05-05 Sessions: user agent, last seen, current flagged, revoke one, revoke others.
- F05-06 If role in `REQUIRE_TWO_FACTOR` and no passkey and no TOTP: all routes except Account and Logout redirect to Account with a banner.
- F05-07 Passkey-only user has no password change form; they can add a password only via a new setup link from an admin (v1: no self-serve add-password).

## Offline

Page readable from last `/api/me`. Mutations that need the server show "Sign in / go online to change this."

## Edge cases

- Revoking the current session is logout.
- Adding a passkey offline is refused with the same banner, not a queue (WebAuthn needs the server challenge).

## GOOD

A member can see which phone is logged in and kick it without admin help.

## DONE

- [ ] Password change kills other session (two Playwright contexts)
- [ ] TOTP enable + login with code
- [ ] Last passkey on passkey-only account cannot be deleted
