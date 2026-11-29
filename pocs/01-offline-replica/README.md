# PoC 01 — Offline replica

## Question

Vite PWA + IndexedDB: does the app shell reload while offline, are writes queued while offline, and does the queue replay when online against a stub Go `/sync` server, idempotently?

## Answer (from `./run.sh`, real output below)

| | Result | Evidence |
|---|---|---|
| a. First load online, SW active | **yes** | `navigator.serviceWorker.controller !== null`, `registration.active`, `/sw.js` |
| b. Offline reload shows shell + IndexedDB boxes | **yes** | offline `page.reload()`, `Seed Box` rendered, server still has 1 row |
| c. 3 adds + 1 rename offline → pending 4, server 0 new | **yes** | pending `4`, `row_count 1`, `seen_count 1`, `server_seq 1` |
| d. Back online → pending 0, pull shows renamed value | **yes** | `Seed Box Renamed` in `/api/sync/pull?cursor=0`, 6 unique current rows later; 4 current boxes, 5 log rows |
| e. Same push twice is idempotent | **yes** | both responses `applied:[1]`, `seen_count`/`server_seq`/`row_count` unchanged |
| f. Second tab shares storage; no duplicate rows | **yes** | both tabs show each other's box, Web Locks makes tab 2 skip (`'skipped'`), 7 seen mutations / 6 unique current rows |
| g. New SW version shows update prompt | **yes, with a caveat** | prompt appears and Update works when the stub serves a byte-changed `sw.js`; see **Limits** |

Overall: **yes** for the core question.

## What is here

- `server/` behaviour lives in `main.go` at the PoC root (Go `net/http` only, **in-memory** state — no SQLite). It serves `web/dist` with SPA fallback; `/sw.js` is sent `Cache-Control: no-cache, no-store, must-revalidate` and `Service-Worker-Allowed: /`.
- `POST /api/sync/push` — max 200 mutations, idempotent on `(client_id, client_seq)`, LWW per entity by `occurred_at`, returns `{applied, cursor, conflicts}`.
- `GET /api/sync/pull?cursor=n` — up to 500 log rows with `server_seq > n`, ordered, plus new cursor.
- `web/src/replica/db.ts` — schema (`boxes`, `mutations`, `meta`), ULID client id, cursor, one-transaction local write. No React.
- `web/src/replica/queue.ts` — pending read/count/ack. No React.
- `web/src/replica/sync.ts` — push-then-pull loop, Web Locks + BroadcastChannel, debounce/focus/online/interval, retry backoff. No React.
- `web/src/App.tsx` — one screen; UI only.
- `web/tests/sync.spec.ts` — Playwright chromium tests a–g.
- `run.sh` — install, build, start stub on **127.0.0.1:8770**, test, stop stub, non-zero on failure.

## Libraries (exact installed versions)

| Package | Version | Role |
|---|---|---|
| `vite` | 8.4.0 (`^8.3.5`) | build |
| `@vitejs/plugin-react` | 6.3.0 | React plugin |
| `react` / `react-dom` | 19.3.1 | UI |
| `typescript` | 5.9.3 | typecheck |
| `vite-plugin-pwa` | 2.0.0 | `generateSW`, `registerType: 'prompt'`, `injectRegister: null` |
| `workbox-window` | 7.4.1 | used by `virtual:pwa-register` for SKIP_WAITING |
| `idb` | **8.0.4** | IndexedDB replica + queue (**chosen**) |
| `dexie` | 4.4.7 | evaluated, not installed |
| `@playwright/test` | 1.65.1 | chromium tests |
| Go | 1.26.3, stdlib `net/http` only | stub |

PWA config decisions: `generateSW` (Workbox builds `sw.js`; `injectManifest` would only be needed for a custom fetch handler), `navigateFallback: '/index.html'`, `navigateFallbackDenylist: [/^\/api\//]` so API requests never get the shell, `clientsClaim: true` so the first load is controlled, `skipWaiting` left false so `prompt` really waits for the user.

### idb vs dexie

| | idb 8.0.4 | dexie 4.4.7 |
|---|---|---|
| Model | thin promise wrapper over raw IDB | higher-level `Table`/schema/query API |
| Size | ~1.2 kB brotli | much larger |
| One transaction over replica + queue | explicit `db.transaction(['boxes','mutations','meta'],'readwrite')` | `db.transaction('rw', ...)` |
| Reactivity | none — we add `useSyncExternalStore` + BroadcastChannel | `liveQuery`/hooks included |
| Engine bug smoothing | none | yes |
| Transaction lifetime | you must not `await` non-IDB work inside a tx | managed differently |

**Recommendation for the real app: idb.** The sync spec needs an exact atomic boundary (row + mutation in one transaction) and a tiny, predictable client; reactivity is a UI concern already solved by `useSyncExternalStore` + BroadcastChannel. Dexie would be worth it if the real app wants `liveQuery`/observability across many tables and is willing to give up that explicit control.

## Several tabs

- One queue per origin/profile, stored in IndexedDB. `client_seq` comes from a counter in the same `meta` store, incremented inside the same transaction as the write — two tabs cannot allocate the same seq.
- BroadcastChannel (`kellerkind-poc-sync-events`) notifies other tabs after a local write or a completed sync, so both pending counts and box lists refresh.
- `navigator.locks.request('kellerkind-poc-sync', { ifAvailable: true }, …)` makes the sync push exclusive across tabs; a second tab **skips** rather than pushing concurrently. Server idempotency on `(client_id, client_seq)` is the safety net. Both are proven in test f.
- `navigator.storage.persist()` is called at startup and displayed; the value is browser policy, not a guarantee.

## Decisive output — `./run.sh` from clean state

Clean state = removed `web/node_modules`, `web/dist`, `web/test-results`, `bin`, `stub.log`, `run.log`, then ran `./run.sh`. Decisive lines (verbatim):

```text
== versions ==
v24.22.1
11.19.1
go version go1.26.3 linux/amd64
== npm install ==
npm warn deprecated glob@11.1.0: Old versions of glob are not supported, and contain widely publicized security vulnerabilities, which have been fixed in the current version. Please update. Support for old versions may be purchased at exorbitant rates by contacting i@izs.me

added 352 packages in 3s
== build web ==

> kellerkind-poc-01-offline-replica@0.0.0 build
> tsc --noEmit && vite build

vite v8.4.0 building client environment for production...
transforming...
✓ 24 modules transformed.
rendering chunks...
computing gzip size...
dist/manifest.webmanifest                          0.16 kB
dist/index.html                                    0.47 kB │ gzip:  0.31 kB
dist/assets/index-Cxz4Dxu6.css                     0.83 kB │ gzip:  0.41 kB
dist/assets/workbox-window.prod.es5-Bd17z0YL.js    5.65 kB │ gzip:  2.20 kB
dist/assets/index-DgZWvDyl.js                    231.92 kB │ gzip: 73.11 kB

✓ built in 159ms

PWA v2.0.0
mode      generateSW
precache  6 entries (233.45 KiB)
files generated
  dist/sw.js
  dist/workbox-9c191d2f.js
== build stub ==
== start stub on 127.0.0.1:8770 ==
== playwright chromium ==

Running 7 tests using 1 worker

  ✓  1 tests/sync.spec.ts:38:3 › offline replica PoC › a. first load online: shell renders and service worker is active (1.1s)
  ✓  2 tests/sync.spec.ts:60:3 › offline replica PoC › b. offline reload: shell and IndexedDB boxes render without network (76ms)
  ✓  3 tests/sync.spec.ts:70:3 › offline replica PoC › c. offline writes: 3 adds + 1 rename queue 4 mutations, server sees none (239ms)
  ✓  4 tests/sync.spec.ts:86:3 › offline replica PoC › d. back online: queue drains, server pull shows the renamed value (37ms)
  ✓  5 tests/sync.spec.ts:107:3 › offline replica PoC › e. replaying the same push twice is idempotent (direct fetch) (16ms)
  ✓  6 tests/sync.spec.ts:133:3 › offline replica PoC › f. second tab shares queue; Web Locks skips concurrent push; no duplicate rows (293ms)
  ✓  7 tests/sync.spec.ts:168:3 › offline replica PoC › g. new service worker version shows the update prompt (registerType prompt) (1.5s)

  7 passed (4.1s)
POC 01: ALL TESTS PASSED
```

## Limits

- **Playwright cannot route service-worker *update* script requests.** Symptom: `page.route('**/sw.js', …)` sees the first registration but not the update check, so a fake new SW cannot be served by interception. Versions: Playwright 1.65.1, bundled Chromium (cache builds 1234/1243/1255), vite-plugin-pwa 2.0.0, workbox-window 7.4.1. Upstream: https://github.com/microsoft/playwright/issues/14711 and https://playwright.dev/docs/service-workers#known-limitations. Consequently test g uses the stub's `POST /api/debug/sw-version` to serve a byte-changed real `sw.js` on the next update check; this is a test fixture, not app code. A full two-build deploy update was not exercised.
- **Only a real phone can prove:** iOS Safari PWA storage eviction (even after `navigator.storage.persist()`), Add to Home Screen / standalone relaunch, iOS-specific SW update timing, real airplane-mode transitions, background-tab suspension, and IndexedDB quota behaviour.
- **Playwright browser contexts are separate storage profiles.** "Same storage" here means a second tab in the same context; a genuinely fresh profile would require `GET /api/sync/snapshot` (spec KK-SYNC-04), which is not in this PoC.
- `navigator.onLine` is a hint; the UI reports it but has no separate "degraded" state when a push fails (`F17` requires that). Retries use 1s/5s/25s/120s backoff only.
- Server state is in memory: a restart loses all rows. No auth/401 handling, photos, conflict toast, 409 app-version banner, clock-skew clamp (±24h), or compaction.

## Things the real app must do differently from `docs/spec/sync.md`

1. `applied` here means **acknowledged**: duplicates are listed so the client can drop them from the queue, but are not re-applied. Spec KK-SYNC-03 says "skip"; the response shape needs that wording pinned down in an ADR.
2. Use SQLite/`modernc.org/sqlite` and auth sessions (401 keeps the queue) instead of the in-memory stub.
3. Add `/api/sync/snapshot` for new clients/profiles; this PoC's initial `cursor=0` pull happens to return the whole log.
4. Implement the conflict toast (KK-SYNC-05), the ±24h `occurred_at` clamp (KK-SYNC-08), photo bytes before mutations (KK-SYNC-06), 409/quota banners (KK-SYNC-10, F17), and compaction (KK-SYNC-09).
5. The pull response is an **event log** (the rename's earlier row is still returned); the client must apply rows in `server_seq` order, which this PoC does. Keep that contract explicit.

## Sources

- Vite PWA guide: https://vite-pwa-org.netlify.app/guide/
- SW strategies/behaviours (`generateSW` vs `injectManifest`, `registerType`): https://vite-pwa-org.netlify.app/guide/service-worker-strategies-and-behaviors
- `generateSW`, `navigateFallbackDenylist`: https://vite-pwa-org.netlify.app/workbox/generate-sw
- `injectManifest`: https://vite-pwa-org.netlify.app/guide/inject-manifest
- Register SW / virtual modules: https://vite-pwa-org.netlify.app/guide/register-service-worker
- Prompt for update: https://vite-pwa-org.netlify.app/guide/prompt-for-update
- Workbox `generateSW`: https://developer.chrome.com/docs/workbox/modules/workbox-build#method-generatesw
- workbox-window 7: https://developer.chrome.com/docs/workbox/modules/workbox-window
- idb: https://github.com/jakearchibald/idb (API, `tx.done`, transaction lifetime rule)
- Dexie: https://dexie.org/docs/ and https://github.com/dexie/Dexie.js
- Web Locks API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API
- BroadcastChannel: https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel
- `navigator.storage.persist()`: https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist
- Playwright service workers + limitation: https://playwright.dev/docs/service-workers and https://github.com/microsoft/playwright/issues/14711
- Playwright `page.route`: https://playwright.dev/docs/api/class-page#page-route
