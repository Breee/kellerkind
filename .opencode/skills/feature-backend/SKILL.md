---
name: feature-backend
description: Use before building or changing any Kellerkind backend feature — Go HTTP handlers, storage, migrations, sync, CLI commands. Defines package layout, reuse rule, and required tests.
---

# Building a backend feature

Stack: Go 1.26, SQLite, single binary embedding the SPA (`cmd/kellerkind`).

## 1. Before writing code
- Spec first in `docs/spec/`; a choice between options gets an ADR in `docs/adr/`.
- Reuse existing packages under `internal/`: `httpx` (responses/errors), `middleware`, `auth`, `database`, `inventory` (store, sync), `off` (product lookup + cache), `users`, `tokens`, `configuration`. Prefer the standard library and existing deps over new ones; a new dependency needs a reason in the issue.

## 2. Building
- Handlers live in the owning package and are wired in `internal/server/server.go`.
- Schema changes are new numbered files in `migrations/` (applied by `internal/database/migrations.go`). Never edit an applied migration.
- Inventory changes go through the sync model in `internal/inventory/sync.go`; offline clients must keep working.
- CLI commands go in `cmd/kellerkind`.
- Never log secrets, credentials or private inventory data.

## 3. Tests (all must pass before deploy)
- `make test` and `go vet ./...`; table tests next to the code (`*_test.go`).
- `make smoke` for anything that changes the served app.
