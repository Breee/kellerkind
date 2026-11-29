# Sync

Related: [data-model.md](data-model.md), [api.md](api.md), [F17-sync-ui.md](features/F17-sync-ui.md). ADRs [0004](../adr/0004-offline-first-indexeddb-sync.md), [0010](../adr/0010-lww-per-entity.md). **PoC** required: [pocs.md](pocs.md) `01-offline-replica`.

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
3. If `navigator.onLine` and session live, push soon (debounce 500 ms). Else wait.

UI never blocks on the network for inventory writes.

## KK-SYNC-03 — Push

`POST /api/sync/push`

```json
{ "client_id": "...", "mutations": [ /* 1–200 */ ] }
```

Server:

1. Reject 401 if session dead. Client keeps the queue.
2. For each mutation in `client_seq` order: if `(client_id, client_seq)` exists, skip (idempotent).
3. Load current row for `entity_id` (including tombstones).
4. Apply LWW ([KK-SYNC-05](#kk-sync-05--lww)).
5. Assign next `server_seq`, persist mutation.
6. Return `{ applied: [...client_seq], cursor: <max server_seq>, conflicts: [...] }`. `applied` lists every acknowledged `client_seq`, also the ones seen before, so the client queue drains after a replay.

Max 200 mutations per request. Client loops until queue empty.

## KK-SYNC-04 — Pull

`GET /api/sync/pull?cursor=<n>`

Returns rows (including tombstones) with `server_seq > cursor`, up to 500, ordered by `server_seq`. Client upserts, advances cursor.

Snapshot: `GET /api/sync/snapshot` once when cursor is missing. Same shape, paginated by `server_seq`.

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
4. Push order: bytes first, then mutations. If bytes fail, mutations that reference the photo wait.

Pull of photo meta without bytes: fetch `GET /api/photos/{sha256}` lazily when a view needs it; cache in IndexedDB.

## KK-SYNC-07 — Auth vs offline

| Action | Offline |
|---|---|
| Open app, browse replica, scan known code, CRUD inventory | yes, if replica exists |
| First visit, login, passkey, TOTP, setup link | no |
| Open Food Facts | no (use typed name / last cache on the item) |
| Print labels | yes for rendering; sending to a network printer is the OS |

If the session is expired when coming back online, the queue stays. UI: "Sign in to sync" ([F17](features/F17-sync-ui.md)). No mutation is dropped.

## KK-SYNC-08 — Multi-tab / multi-device

- One queue per origin per browser profile.
- Two devices editing the same item: LWW, last `occurred_at` wins.
- Clock skew: accept `occurred_at` within ±24h of server now; if ahead, clamp to server now and still apply. If behind more than 24h, still apply but the write is likely to lose LWW. **PoC** to confirm this is enough; no NTP on the phone.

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
