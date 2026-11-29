---
status: accepted
date: 2026-11-29
deciders: bree
---

# 10. Last-write-wins per entity, tombstones

## Context

Two household members may edit the same box offline. Field-level CRDTs are heavier than the product needs.

## Decision

Last-write-wins on the whole entity, compared by `occurred_at` then `server_seq`. `occurred_at` beyond server now + 5 min is clamped to server now before the comparison (small clock skew is tolerated). Deletes are tombstones. A rejected mutation keeps its reason so replays report the same conflict. Conflicts surface as a toast after pull, no merge UI in v1.

## Consequences

Concurrent edits of different fields on one item can lose one field. Acceptable for v1. Mutation push is idempotent on `(client_id, client_seq)`.
