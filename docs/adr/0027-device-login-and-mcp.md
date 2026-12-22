---
status: accepted
date: 2026-12-22
deciders: bree
---

# 27. Device-code CLI login and an authenticated MCP endpoint

## Context

Agents and scripts need to read and change the inventory without the browser. [ADR 0006](0006-auth-copied-from-wedwise.md) and [security.md](../spec/security.md) deliberately excluded device-code login. Wedwise (`cmd/wedwise`) already ships `wedwise login <url>` (device code, approved in the browser) and an MCP server. Issue #94 asks for the same for Kellerkind, with the MCP endpoint on the server (`/api/mcp`), authenticated with the web login.

## Decision

- **Device-code login.** `POST /api/auth/device` starts a request and returns a secret `deviceCode` and a short `userCode`. The user approves the code at `/device` while signed in. `POST /api/auth/device/token` polls with the device code (2 s interval, 10 min lifetime) and, once approved, returns a bearer token.
- **Tokens are sessions.** An approved device login creates a row in the existing `sessions` table with `kind = 'device'` and a `name` (the host name). The bearer token is random 32 bytes; only `sha256(token)` is stored (same as cookies). A device session expires after 24 h and has no idle extension beyond that. Revoking it in Account ends it like any session. Reusing the table means one revocation path and one identity path.
- **MCP over HTTP.** `POST /api/mcp` takes JSON-RPC 2.0 messages. It accepts a session cookie or `Authorization: Bearer <token>`. Tools are filtered by the caller's permissions, the same model as `RequirePermission`.
- **Token storage on the CLI.** The OS keyring (`github.com/zalando/go-keyring`); if none is available, a file with mode `0600` in the config directory. Same as Wedwise.

## Consequences

- Bearer tokens are as strong as a session cookie and can be revoked from Account. A leaked token grants what its user may do, so tokens expire in 24 h.
- The device flow adds two public endpoints. They share the login rate limit.
- Cookie `CSRF` checks do not apply to bearer requests (no ambient credential); the bearer path must not read the cookie.
- MCP writes reuse the sync push path, so there is one validated write path.
