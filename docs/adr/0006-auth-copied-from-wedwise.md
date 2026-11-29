---
status: accepted
date: 2026-11-29
deciders: bree
---

# 06. Auth behaviour copied from Wedwise

## Context

Wedwise already has setup links, passkeys, TOTP, sessions, Origin checks, argon2id.

## Decision

Reuse that behaviour for Kellerkind. No public sign-up. Setup link (7 days) for password or passkey. Passkey-first login. Optional TOTP. Account page lists sessions.

Out of v1: guest accounts, CLI device-code login, OIDC.

## Consequences

Session lifetime is not copied: see [0011](0011-cellar-sessions.md). Roles are `admin`/`member` only. **PoC** `05-webauthn-setup`.
