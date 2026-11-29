---
status: accepted
date: 2026-11-29
deciders: bree
---

# 11. Long sessions for cellar trips

## Context

Wedwise sessions are 24h / idle 2h. A phone that signed in last weekend must still open boxes in the cellar with no radio. Re-login needs the network.

## Decision

Default `SESSION_MAX_AGE=2160h` (90 days), `SESSION_IDLE_TIMEOUT=720h` (30 days). Revoke from Account on another device. Not a substitute for replica encryption.

## Consequences

Stolen unlocked phone stays signed in longer. Documented in [security.md](../spec/security.md) KK-SEC-09.
