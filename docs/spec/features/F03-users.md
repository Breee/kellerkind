# F03 — User admin and setup links

Phase: 2. Depends: F02. PoC: `05-webauthn-setup`. [security.md](../security.md) KK-SEC-01, [api.md](../api.md) KK-API-03.

## Summary

Admins create household members. Each gets a one-time setup link (7 days) to set a password or a passkey.

## Requirements

- F03-01 `POST /api/users` `{username, display_name, role}` → `{ id, setup_url }`. Only admin.
- F03-02 Setup URL `{BASE_URL}/setup/{token}`. Token random 32 bytes, only hash stored, TTL 7d, one-time. New link invalidates old ones for that user.
- F03-03 Setup page shows display name. Actions: set password (min 10 chars) or "Mit Passkey einrichten".
- F03-04 Redeeming a link with a password always signs the user in. If the role requires two-factor and no factor exists yet, the response has `two_factor_setup_required: true` and the session reaches only Account (`/api/me*`) and logout until TOTP or a passkey is enrolled — the user is not sent back to login.
- F03-05 Passkey on setup: user verification, consume token without password, session starts.
- F03-06 List users: username, display name, role, active, last seen, 2FA flags. A user whose display name is empty or equals the user name is shown with one name, in the list and on the account card. Instance settings are on one screen "Einstellungen" (`/more/settings`), listed in "Mehr" and the rail for all users. It holds Kategorien (all users) and household name and default language (admin only; a member sees only Kategorien). "Benutzer" is shown only to admins, in "Mehr" and in the desktop rail; a non-admin never sees it and lands on "Scannen" if its URL is opened directly.
- F03-07 Deactivate / reactivate with a switch that shows the word "aktiv" / "inaktiv" beside it. Delete user. Last active admin cannot be deactivated or deleted.
- F03-08 Reset TOTP for a user (admin).
- F03-09 CLI `kellerkind user create` and `user setup-link` print the URL to stdout.
- F03-10 Empty DB + `BOOTSTRAP_ADMIN` creates that admin and logs the URL once.
- F03-11 "Neuer Benutzer" opens a modal sheet. The setup link (new user or new link) is shown in a modal sheet with a copy button.

## Offline

Setup and admin need network.

## Edge cases

- Expired token: "Link abgelaufen, Admin um einen neuen bitten."
- Reused token: same as invalid.
- Username collision: `409 conflict`.

## GOOD

Admin never chooses another person's password. Member opens one link on their phone and is in.

## DONE

- [ ] Create user → setup password → login
- [ ] Create user → setup passkey → passkey login
- [ ] New setup-link invalidates old
- [ ] Last admin delete rejected
- [ ] CLI create prints https URL
