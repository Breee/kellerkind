# Architecture

Related: [data-model.md](data-model.md), [sync.md](sync.md), [api.md](api.md), [security.md](security.md), [F18-deploy.md](features/F18-deploy.md). ADRs [0002](../adr/0002-go-sqlite-embedded-spa.md), [0004](../adr/0004-offline-first-indexeddb-sync.md), [0007](../adr/0007-react-tanstack-shadcn.md).

## KK-ARCH-01 — One process

One Go binary serves:

- the embedded SPA (`web/dist`)
- `/api/*` JSON
- `/api/photos/*` blobs (authenticated)
- `/b/{code}` — QR landing; SPA route, works as a normal URL so any camera app can open a box when online

State on disk, next to each other:

- `kellerkind.db` — SQLite (modernc.org/sqlite, `CGO_ENABLED=0`)
- `photos/` — image files, names = content sha256
- config via env / YAML, same pattern as Wedwise

No extra daemon, no Redis, no Postgres.

## KK-ARCH-02 — Clients

| Client | Role |
|---|---|
| Installed PWA on a phone | Primary. Scan, edit in the cellar. |
| Desktop browser | Print labels, bulk edit, user admin. |
| Any camera app | Opens `{BASE_URL}/b/{code}` when online. |

No native app in v1.

## KK-ARCH-03 — Stack

### Frontend (`web/`)

- React 19, TypeScript, Vite
- TanStack Router (file routes), TanStack Query, TanStack Form
- Tailwind v4 + shadcn/ui (Radix)
- PWA: installable, app shell cached, camera
- IndexedDB replica + mutation queue ([sync.md](sync.md))
- `qrcode` for rendering labels; camera decode **PoC** ([pocs.md](pocs.md))
- i18n: `de` default, `en` ([F04](features/F04-i18n.md))

Wedwise `web/` is the scaffold to copy (Vite, TanStack, shadcn, Playwright), not the visual theme.

### Backend

- Go, `chi`, `modernc.org/sqlite`
- argon2id passwords, WebAuthn, TOTP — behaviour copied from Wedwise ([security.md](security.md))
- CLI under `cmd/kellerkind` for first admin, user create, backup
- HTTP API in [api.md](api.md)

Code is not copied blindly. Auth *behaviour* is the same; package layout may follow Wedwise where it fits.

## KK-ARCH-04 — Offline shape

```
phone (no radio)
  service worker  → app shell, i18n, icons
  IndexedDB       → replica of sections, locations, boxes, items, codes, photos (blobs)
  mutation queue  → ordered local writes
  camera          → QR / barcode, no network

phone (radio back)
  POST /api/sync/push   mutations
  GET  /api/sync/pull   since cursor
  PUT  /api/photos      pending blobs
  auth cookie / re-login if session dead
```

Login, setup, passkey, TOTP, and Open Food Facts lookup need the network. Inventory CRUD does not.

## KK-ARCH-05 — Trust

- One household. Every `admin` and `member` may read and write the whole inventory.
- `admin` also manages users and instance settings.
- The server is trusted. The replica is not encrypted at rest on the device.
- `BASE_URL` is the only origin that may receive logins (Origin check), like Wedwise.

## KK-ARCH-06 — Deploy

- Multi-stage Dockerfile: node build `web/` → Go build → distroless static, user 1000
- Image to GHCR, signed (copy Wedwise release workflow once it exists)
- Helm chart: Deployment, Service, Ingress, PVC for db+photos, Secret for `SESSION_SECRET` and `DATA_KEY`
- `make up` / `make down` with docker compose for local dev

Details: [F18](features/F18-deploy.md).

## KK-ARCH-07 — Config (minimum)

| Env | Required | Meaning |
|---|---|---|
| `SESSION_SECRET` | yes, ≥16 chars | Session cookie + encrypt TOTP secrets |
| `DATA_KEY` | yes, ≥32 chars | At-rest encryption of TOTP secrets / backups (same role as Wedwise) |
| `BASE_URL` | yes | Public origin, WebAuthn RP id, QR URL prefix |
| `DATA_DIR` | no, default `./data` | SQLite + photos |
| `LISTEN` | no, default `:8080` | Bind address |
| `DEFAULT_LOCALE` | no, default `de` | UI locale for new browsers |
| `SESSION_MAX_AGE` | no, default `2160h` (90d) | [ADR 0011](../adr/0011-cellar-sessions.md) |
| `SESSION_IDLE_TIMEOUT` | no, default `720h` (30d) | |
| `REQUIRE_TWO_FACTOR` | no | Roles that must set passkey or TOTP (`admin`, `member`) |
| `TRUST_PROXY_HEADERS` | no | Honour `X-Forwarded-For` from a trusted reverse proxy |
| `BOOTSTRAP_ADMIN` | no | Username created as admin with a setup link on an empty users table |

v1 reads configuration from these environment variables only. `SESSION_SECRET` must be at least 16
characters, `DATA_KEY` at least 32 and different from it; `BASE_URL` must be an absolute http(s) URL
without a trailing slash. Missing or invalid required values exit 1 with a log line.

## KK-ARCH-08 — Repo layout (when code exists)

```
cmd/kellerkind/     CLI + server entry
internal/           Go packages
migrations/         SQL
web/                React app
charts/kellerkind/  Helm
pocs/               Proofs of concept
docs/spec/          this spec
docs/adr/
ai-docs/
```

Until Phase 2, only spec and `pocs/` exist.

## KK-ARCH-09 — Testing

- Go: `go test ./...` (auth, sync apply, invariants)
- Web unit: not required in v1 beyond TypeScript `tsc`
- Playwright smoke against the compose stack (`make smoke`, own project and port): login, create box, scan route, offline edit, sync
- Helm lint + template in CI
