---
status: accepted
date: 2026-11-29
deciders: bree
---

# 02. Go + SQLite + embedded SPA, like Wedwise

## Context

Sync backend options: Go+SQLite like Wedwise, Postgres+ElectricSQL, or local-only.

## Decision

One Go binary, `modernc.org/sqlite` (`CGO_ENABLED=0`), React SPA embedded, Docker distroless, Helm. The browser holds a replica and syncs to this process.

## Consequences

Wedwise is the template for build, CI, chart, auth packages. ElectricSQL is not used. A small sync API must be written ([sync.md](../spec/sync.md)). **PoC** `01-offline-replica` before inventory features.
