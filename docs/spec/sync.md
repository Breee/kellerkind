# Sync

Related: [sync-cases.md](sync-cases.md) (formal model and case matrix), [data-model.md](data-model.md), [api.md](api.md), [F17-sync-ui.md](features/F17-sync-ui.md). ADRs [0004](../adr/0004-offline-first-indexeddb-sync.md), [0010](../adr/0010-lww-per-entity.md), [0025](../adr/0025-push-does-not-advance-pull-cursor.md). **PoC** required: [pocs.md](pocs.md) `01-offline-replica`.

## Goal

A phone that has signed in once can open the app, scan a box, add or change items, and take a photo with no network. When the radio is back, those changes appear on the other household devices.

## KK-SYNC-01 — Replica

After a successful login the client pulls a snapshot (all non-compacted rows) into IndexedDB. After that it only pulls `server_seq > cursor`.

Replica stores: sections, locations, codes, boxes, items, photo meta, photo blobs the user has seen or taken. Auth tables are not replicated.

The replica belongs to one `client_id` (ULID, created on first launch, persisted). Clearing site data creates a new client and needs a full pull.

## KK-SYNC-02 — Writes

Every user edit:

1. Apply to IndexedDB immediately.
2. Append a mutation `{client_id, client_seq, entity, entity_id, op, payload, occurred_at, actor_id}`.
   `actor_id` may be sent for readability but the server ignores it: `updated_by` and the mutation log
   always use the identity of the session that pushed the batch.
3. If `navigator.onLine` and session live, push soon (debounce 500 ms). Else wait.

UI never blocks on the network for inventory writes.

## KK-SYNC-03 — Push

`POST /api/sync/push`

```json
{ "client_id": "...", "mutations": [ /* 1–200 */ ] }
```

Server:

1. Reject 401 if session dead. Client keeps the queue.
2. Sort the batch by `client_seq` ascending, independent of the order in the request (LWW ties are
   broken by `server_seq`, so the client's sequence is authoritative).
3. For each mutation: if `(client_id, client_seq)` exists, answer from the stored outcome (idempotent):
   applied seqs again in `applied`, rejected seqs again in `conflicts` with the original reason.
4. Load current row for `entity_id` (including tombstones).
5. Apply LWW ([KK-SYNC-05](#kk-sync-05--lww)).
6. Assign next `server_seq`, persist mutation with its outcome (`applied_seq`, rejection reason and
   loser info) so replays are identical.
7. Return `{ applied: [...client_seq], cursor: <max server_seq>, conflicts: [...] }`. `applied` lists
   every `client_seq` that actually changed a row, also ones seen before. `conflicts` lists every
   rejected or losing seq, also on replay, with a human-readable server `message`. The client removes
   from its queue every applied or LWW-losing seq. A non-LWW rejection remains in the queue with its
   exact reason and is not retried unchanged. It remains visible in the working copy and pending UI;
   an explicit new edit supersedes it, while Retry and confirmed Discard provide explicit recovery.
   An earlier rejected mutation blocks later mutations of the same entity; independent work continues.
   The response `cursor` reports the current server sequence for observability only: it is not a read
   acknowledgement and MUST NOT advance the client's pull cursor, because another client may have
   committed earlier rows that this client has not downloaded yet.

Max 200 mutations per request. Client loops until queue empty.

## KK-SYNC-04 — Pull

`GET /api/sync/pull?cursor=<n>`

Returns rows (including tombstones) with `server_seq > cursor`, up to 500, ordered by `server_seq`. Reference selection and full-row reads share one consistent SQLite read transaction. The client stores downloaded base rows separately from the visible working copy, recomputes affected rows over pending mutations, and commits rows and cursor in one IndexedDB transaction. Push responses never advance it.

Snapshot: `GET /api/sync/snapshot` for first use and the one-time repair of pre-#87 replicas. Without a query it returns one complete, consistent, non-paginated `{rows, read_through}` response. Legacy `?cursor=n` requests receive the same complete rows with `cursor=read_through` and `more=false` for old cached frontends during a backend-first rollout. Repair atomically replaces the base, preserves/recomputes queued visible edits, publishes `max(old_cursor,read_through)`, and marks `reconciled-v1` in IndexedDB. Failure changes no live replica state.

## KK-SYNC-05 — LWW

Per entity id, not per field.

Incoming wins if:

- no current row, or
- `incoming.occurred_at > current.updated_at`, or
- timestamps equal and `incoming` comes from a later applied `server_seq` (the one being assigned is later than current)

Otherwise the incoming mutation is recorded (idempotency) but does not change the row. Response lists it under `conflicts` with `{ entity_id, winner_updated_at, winner_by }`.

Client on conflict: keep the replica as the server now has it after a pull (pull follows every push). Show a toast: "Change to {name} was overwritten by {display_name}". No merge editor in v1.

Deletes are LWW too: a later upsert revives; a later delete tombstones.

## KK-SYNC-06 — Photos

Photo bytes are not in the mutation payload.

1. Client writes blob to IndexedDB, meta row with `local_only=true`.
2. Upload `PUT /api/photos/{sha256}` with JPEG body when online. Idempotent if already stored.
3. Mutation `upsert photo` then `upsert box|item` with `photo_id`.
4. Push order: bytes first, then mutations. If bytes fail or the local blob is missing, only the photo mutation and mutations that reference it wait. Later independent valid mutations continue syncing.
5. Keep the failure as a sanitized local diagnostic. The user may retry, replace the bytes under the same photo ID, or confirm discard. Replacement rewrites the queued photo payload; discard clears queued and local box/item references before its photo tombstone. These transformations are atomic and preserve unrelated mutations.

Pull of photo meta without bytes: fetch `GET /api/photos/{sha256}` lazily when a view needs it; cache in IndexedDB.

## KK-SYNC-07 — Auth vs offline

| Action | Offline |
|---|---|
| Open app, browse replica, scan known code, CRUD inventory | yes, if replica exists |
| First visit, login, passkey, TOTP, setup link | no |
| Open Food Facts | no (use typed name / last cache on the item) |
| Print labels | yes for rendering; sending to a network printer is the OS |

If the server says the session is gone (401) when the app opens, it shows the login screen; it does not open on the cached identity. A 401 while the app is open shows the "Sign in to sync" banner. The queue stays in the replica and is pushed after sign-in as the same user. No mutation is dropped. Without network the cached identity keeps the replica usable ([F17](features/F17-sync-ui.md)).

## KK-SYNC-08 — Multi-tab / multi-device

- One queue per origin per browser profile.
- Two devices editing the same item: LWW, last `occurred_at` wins.
- Clock skew: `occurred_at` later than server now + 5 min is clamped to server now and still applied
  (small skew is tolerated). A timestamp behind server time is never clamped; if it is older than the
  current row it simply loses LWW. No NTP on the phone.

## KK-SYNC-09 — Compaction

Server may drop mutations and tombstones older than 90 days and below a `sync_cut` if every known client cursor is above that cut. Unknown clients do a snapshot. v1 may skip compaction and keep the log; then this is a Phase 5 task.

## KK-SYNC-10 — Failure

| Case | Behaviour |
|---|---|
| 5xx / timeout | retry with backoff 1s, 5s, 25s, cap 2 min |
| 409 schema / app version | stop, banner "Update the app to sync" |
| 413 payload | split batch |
| quota IndexedDB | refuse new photos first, then refuse new mutations, banner |
| two logins on same browser | one replica; switching user wipes replica after confirm |

## KK-SYNC-11 — Wire shapes (backend)

`POST /api/sync/push` answers `{ "applied": [<client_seq>...], "cursor": <number>, "conflicts": [...] }`.
`applied` contains every client_seq that actually changed a row, including ones already seen on a retry;
`cursor` is the current global `server_seq`. A mutation that lost or was rejected appears once in
`conflicts` — including on replay, with the original reason — and never in `applied`. Applied and LWW-losing
mutations leave the local queue. A non-LWW rejection stays queued with its reason until explicit recovery.
Conflict shape: `{ "client_seq", "entity_id", "reason", "winner_updated_at", "winner_by", "message" }`, where
`reason` is `lww` (older write lost), `invalid` (format/range), `conflict` (uniqueness, reference or
delete rule) or `limit` (entity count v1). For non-LWW rejections the winner fields are empty unless a
row exists; the client learns the authoritative state from the pull that follows every push.

`GET /api/sync/pull?cursor=n` answers
`{ "rows": [...], "cursor": <last server_seq in this page>, "more": bool }`, at most 500 rows per page.
`GET /api/sync/snapshot` answers `{ "rows": [...], "read_through": <server_seq boundary> }` with all current rows. For backward compatibility during a backend-first rollout, legacy `GET /api/sync/snapshot?cursor=n` retains the paginated `{ "rows", "cursor", "more" }` response; new clients always omit the query.
Every row carries `entity`, `id`, `server_seq`, `updated_at`, `updated_by`, `deleted_at` and these
entity fields:

| entity | Fields |
|---|---|
| `section` | `name`, `slug`, `icon`, `color`, `sort`, `archived_at` |
| `location` | `parent_id`, `name`, `kind`, `sort` |
| `code` | `code`, `box_id`, `batch_id`, `retired_at`, `created_at` |
| `box` | `name`, `section_id`, `location_id`, `notes`, `photo_id` |
| `item` | `box_id`, `name`, `quantity`, `unit`, `expiry`, `barcode`, `product_name`, `notes`, `photo_id`, `sort` |
| `photo` | `sha256`, `mime`, `width`, `height`, `bytes`, `local_only` |

`local_only` is a JSON boolean; all other nullable fields are `null`. Rows are returned regardless of
`deleted_at` (tombstones included). Seeded sections and `POST /api/codes/batch` codes get a
`server_seq` and therefore appear in pull/snapshot.

Photo bytes are separate from meta: `PUT /api/photos/{sha256}` stores the JPEG, the client then pushes
an `upsert photo` mutation with the meta fields. The server never creates the meta row from the upload
and never re-encodes: the stored bytes equal the uploaded bytes. It only validates that the JPEG
decodes, has no EXIF APP1 segment and is at most 1600 px on its longest side, otherwise `400 invalid`.

`X-Kellerkind-Client` is mandatory on `/api/sync/*` and must carry the same major version (currently
`1`); missing or wrong major answers `409 app_version`. Health, auth, user and admin routes are
unaffected (see KK-API-05).

