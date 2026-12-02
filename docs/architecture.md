# Architecture

How the code is put together. The rules (what must be true) are in [spec/architecture.md](spec/architecture.md) (`KK-ARCH-*`) and [spec/sync.md](spec/sync.md) (`KK-SYNC-*`); this page is the map for developers. Commands and workflow: [development.md](development.md).

## Big picture

```
phone / browser                                   server (one Go binary)
┌────────────────────────────────┐                ┌───────────────────────────────┐
│ React PWA (web/src)            │                │ chi router  internal/server   │
│  routes/  screens              │   /api/*       │  auth, users, twofactor       │
│  components/  UI               │ ─────────────▶ │  inventory  (sync, codes)     │
│  replica/  IndexedDB + queue   │  push / pull   │  off  (Open Food Facts cache) │
│  service worker (pwa.ts)       │ ◀───────────── │  photos  (files by sha256)    │
└────────────────────────────────┘                │ SQLite kellerkind.db, photos/ │
                                                  │ embedded web/dist (web/embed) │
                                                  └───────────────────────────────┘
```

- One process, no other services. SQLite via `modernc.org/sqlite` (no CGO).
- The SPA is built into `web/dist` and embedded with `go:embed` (`web/embed.go`). A new frontend needs a new binary.
- `/b/{code}` is a normal SPA route, so any camera app can open a box.

## Frontend (`web/src`)

| Part | Role |
|---|---|
| `routes/` | TanStack file routes, one file per screen (`boxes.$id.tsx`, `plan.$id.tsx`, `more.*.tsx`). `routeTree.gen.ts` is generated at build. `__root.tsx` holds the frame (top bar, bottom bar, rail), login check and replica start. |
| `components/` | Screens' building blocks. Big ones: `Plan.tsx` (room/shelf plan and editor), `Shelf.tsx` (shelf front, size), `BoxView.tsx` (box page, unknown code), `AddItems.tsx` (add sheet), `LocationPicker.tsx`, `Scanner.tsx`. Shared: `Sheet.tsx` (`<dialog>` bottom sheet), `Confirm.tsx`, `forms.tsx`, `ui/` (shadcn-style primitives). |
| `replica/` | Offline data: `db.ts` (IndexedDB stores, meta, account switch), `queue.ts` (mutation queue), `sync.ts` (push/pull loop, status), `hooks.ts` (`useReplicaList`, `useReplicaRow`), `validation.ts` (same rules as the server), `types.ts`. |
| `lib/` | Pure helpers, most with unit tests: `plan.ts` (grid, blocks, shelf layout), `search.ts`, `expiry.ts`, `itemtypes.ts`, `labels.ts`, `i18n.ts`, `nav.ts`, `writes.ts` (`runWrite` wraps a replica write and returns a message). Server-only data (users, instance) goes through TanStack Query in `queries.ts` / `api.ts`. |
| `locales/` | `de.ts` (default) and `en.ts`; the key sets must match (unit test). |

### Data flow of an edit

1. A screen calls `runWrite(() => writeEntity(...) | writeBatch([...]))`.
2. `replica/db.ts` writes IndexedDB at once and appends a mutation to the queue (KK-SYNC-02).
3. The replica version is bumped; every `useReplicaList` re-reads, so the UI updates without the network.
4. `sync.ts` pushes the queue when online (debounced), then pulls rows with `server_seq > cursor` (KK-SYNC-03/04).
5. Conflicts are decided by last-write-wins on the server (KK-SYNC-05) and come back in the pull.

Never call the API directly for inventory data. Login, setup, passkeys, TOTP, user admin, household settings and product lookup are online-only and use `api.ts`.

### Account switch

The replica belongs to one user. When another user logs in on the same device, `initReplica` notices the stored user differs and `SyncBanners.tsx` asks to wipe local data (F17-08) before syncing.

## Backend (`cmd/`, `internal/`)

| Package | Role |
|---|---|
| `cmd/kellerkind` | CLI: `serve`, first admin, setup links, backup. |
| `server` | Router, middleware wiring, static SPA, feature tests. |
| `inventory` | Sync push/pull/snapshot, LWW, codes, photos, validation of blocks. |
| `auth`, `twofactor`, `users`, `tokens`, `sealed` | Sessions, argon2id, lockout, permissions, WebAuthn, TOTP, setup tokens, encrypted secrets. |
| `off` | Open Food Facts lookup with SQL cache. |
| `configuration`, `database`, `httpx`, `middleware`, `version` | Env/YAML config, SQLite + migrations (`migrations/`), JSON helpers, logging, rate limit. |

The server is the authority: it re-checks every mutation (`inventory/sync.go`) and assigns `server_seq`. The client validation in `replica/validation.ts` only gives early feedback.

## Domain

Places form a tree (`location` rows: site → room → furniture/stack → compartment). Furniture and rooms have a plan: a grid of blocks (ADR 0017, cells ADR 0019). Boxes sit in a place and carry a QR code (`code` rows; a code can be retired and replaced). Items belong to a box; their fields depend on the item type (F20). Sections (German UI: "Kategorie") group boxes. Details: [spec/data-model.md](spec/data-model.md).

## Testing

| Level | Where | Notes |
|---|---|---|
| Go | `internal/**/_test.go` | `make test` |
| Unit | `web/src/**/*.test.ts` | vitest; pure logic in `lib/`, `replica/` |
| e2e | `web/e2e/*.spec.ts` | Playwright against the real Go server with the **built** bundle, phone viewport 390×844; `targets.spec.ts` audits 44 px hit areas |

## Deploy

Multi-stage Docker image (node → Go → distroless). Local: `make https` serves `https://kellerkind.local` behind Traefik with a local CA and announces it via mDNS. Cluster: Helm chart in `charts/kellerkind` (KK-ARCH-06, F18).

## Where decisions live

- Behaviour: `docs/spec/` (requirement ids like `F19-15`, `KK-UI-08`; cite them in code comments).
- Choices between options: `docs/adr/NNNN-*.md`.
- Known limits: `ai-docs/caveats.md`.
