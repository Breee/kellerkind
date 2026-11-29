# PoC 05 — one-time setup link + discoverable passkey login

## Question

Does a one-time setup link + passkey creation, then a discoverable (usernameless)
passkey login, work with Go `github.com/go-webauthn/webauthn` and SQLite
(`modernc.org/sqlite`, `CGO_ENABLED=0`) on `http://localhost`?

**Verdict: PASS.** All three steps (setup → one-time consumption → usernameless
login after clearing cookies) completed in Chromium with a CDP virtual
authenticator.

## How to run

From this directory (no other repo paths are touched):

```sh
npm install      # installs @simplewebauthn/browser and @playwright/test
./run.sh
```

`run.sh` builds the Go server with `CGO_ENABLED=0`, starts it on
`http://localhost:8765`, extracts the printed `SETUP_URL`, runs the Playwright
test with a CDP virtual authenticator, stops the server, and exits non-zero on
any failure. Playwright browsers are read from `~/.cache/ms-playwright`
(chromium revision 1255 for Playwright 1.65.1).

## Decisive output (actual run, 2026-11-29)

```text
== build (CGO_ENABLED=0) ==
== start server ==
SETUP_URL=http://localhost:8765/setup/0YVsJBHH21mq4K1XZGWXvrcupouy-8-fdn0BVh8fs6Y
== playwright test ==

Running 1 test using 1 worker

VIRTUAL_AUTHENTICATOR=dfe8406b-8088-4b12-a4e1-67f8ffb21a34
SETUP_ME=200 {"username":"bree"}
REUSED_SETUP_BEGIN=409 {"error":"setup link invalid, expired or already used"}
REUSED_SETUP_UI=ERROR: /api/setup/0YVsJBHH21mq4K1XZGWXvrcupouy-8-fdn0BVh8fs6Y/passkey/begin -> HTTP 409: {"error":"setup link invalid, expired or already used"}

ME_AFTER_CLEAR_COOKIES=401
DISCOVERABLE_OPTIONS={"challenge":"hrcZGWf9givsbWhWfuS5I9KtRa14I0Lai4tpkLQBZwc","timeout":300000,"rpId":"localhost","userVerification":"required"}
DISCOVERABLE_LOGIN_ME=200 {"username":"bree"}
  ✓  1 [chromium] › webauthn.spec.js:6:1 › one-time setup passkey then discoverable usernameless login (499ms)

  1 passed (1.2s)
PASS: setup link, one-time consumption, and discoverable login all verified
```

`SETUP_ME` proves (a): after clicking "Set up with passkey", `/api/me` returns
`bree`. `REUSED_SETUP_*` proves (b): the same link is rejected with HTTP 409 at
both the API and UI level. `ME_AFTER_CLEAR_COOKIES=401` plus
`DISCOVERABLE_OPTIONS` (no `allowCredentials`, no user id) and
`DISCOVERABLE_LOGIN_ME` prove (c): after cookies are cleared, the browser
presents a resident credential and the server resolves the user solely from the
assertion's user handle.

## Exact versions used

| Component | Version |
|---|---|
| Go | go1.26.3 (binary built with `CGO_ENABLED=0`) |
| `github.com/go-webauthn/webauthn` | v0.18.2 |
| `github.com/go-webauthn/x` | v0.3.1 (resolved by v0.18.2) |
| `modernc.org/sqlite` | v1.62.0 |
| `@simplewebauthn/browser` | 14.0.0 (`^14.0.0`, as in Wedwise) |
| `@playwright/test` | 1.65.1 (`^1.65.1`, as in Wedwise) |
| Chromium | Playwright revision 1255 |

Reference implementation read first: Wedwise
`internal/twofactor/webauthn.go`, `internal/users/setup.go`,
`web/src/lib/webauthn.ts`. Library docs read first: go-webauthn README/package
docs (including `Credential` storage guidance) and the
`@simplewebauthn/browser` README + https://simplewebauthn.dev/docs/packages/browser.

## Findings that matter for the real app

1. **Options JSON needs unwrapping.** `webauthn.BeginRegistration` returns a
   `protocol.CredentialCreation` whose JSON has a top-level `publicKey` key
   (`{"publicKey":{...}}`, suitable for `navigator.credentials.create`).
   `startRegistration({optionsJSON})` expects the *inner* object. Passing the
   serialized struct directly fails in the browser with
   `TypeError: Cannot read properties of undefined (reading 'replace')`.
   This PoC sends `options.Response` (same for `CredentialAssertion.Response`
   on login). Do not double-wrap.

2. **RP ID vs origin.** Config used `RPID: "localhost"` (no scheme, no port)
   and `RPOrigins: []string{"http://localhost:8765"}` (exact scheme + host +
   port). `http://localhost` counts as a secure context, so no HTTPS or special
   flag was needed. For production use the real hostname as RP ID and the full
   HTTPS origin(s) in `RPOrigins`; changing RP ID invalidates existing
   credentials.

3. **Ceremony state must be saved between begin and finish.** Each Begin call
   returns `webauthn.SessionData` (challenge, RP ID, expiry, user handle for
   registration, etc.). This PoC stores it in an in-memory map under a random
   opaque id, returns that id to the client, and consumes it exactly once with
   a kind check (`register` vs `login`). The library docs require this data to
   be integrity-protected and anchored to the user agent; the real app should
   put it in server-side session storage (not in a client-writable cookie).

4. **What to persist per credential.** Store the whole `webauthn.Credential`
   JSON (ID, PublicKey, Flags, Authenticator.SignCount/AAGUID/clone warning,
   Attestation, Extensions) plus a queryable `credential_id` column; write the
   updated credential back after every successful assertion (sign count,
   backup state, UV latch). The library docs additionally recommend explicit
   `rpid` and a per-user opaque stable `user_handle` column; this PoC keeps the
   requested simple schema and derives the handle from the numeric user id, so
   the real app should add those columns. Credentials must be partitioned by
   RP ID.

5. **Discoverability and verification are required on both sides.**
   Registration used `ResidentKey: required` and `UserVerification: required`;
   login used `BeginDiscoverableLogin(WithUserVerification(required))` with no
   `allowCredentials` and no user id. `ValidateDiscoverableLogin` calls a
   handler with the assertion's user handle to find the account; this PoC also
   checks the UV flag explicitly before issuing a session.

6. **One-time setup link.** Only `sha256(token)` is stored. Both begin and
   finish re-check `consumed_at IS NULL AND expires_at > now`; the credential
   insert and the token consumption happen in one transaction, so a replay
   gets HTTP 409 (and a second UI attempt shows an error). The session cookie
   is an opaque random id in the `sessions` table, HttpOnly + SameSite=Lax.

7. **Client delivery without a bundler.** The installed
   `@simplewebauthn/browser` ESM directory is served directly under
   `/vendor/` and imported as a module from `/static/app.js`; no Vite/esbuild
   step was needed. The CDP virtual authenticator
   (`WebAuthn.enable`, `addVirtualAuthenticator` with `protocol: ctap2`,
   `transport: internal`, `hasResidentKey`, `hasUserVerification`,
   `isUserVerified` all true) persists across navigations in the same context.

8. **No library limitation was found.** The only failure during development
   was finding 1 (an integration mismatch between the two libraries' option
   shapes); after correcting it, both ceremonies verified on the first try.
