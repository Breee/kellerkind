# Sync protocol and cases

Normative companion to [sync.md](sync.md), ADR [0025](../adr/0025-push-does-not-advance-pull-cursor.md), and [F17](features/F17-sync-ui.md). Design: #89; implementation: #87.

## Why the app has a local database

The normal flow is **online → offline in the cellar → back online**. The browser loads the inventory while online, reads and edits its IndexedDB working copy in the cellar, then pushes queued edits and pulls other devices' edits when connectivity returns. IndexedDB is for offline availability, not a second source of truth. The server remains authoritative.

This is event-driven state replication, not event sourcing: the server stores current rows plus tombstones and mutation outcomes; clients receive current rows rather than replaying history.

## Definitions and set model

- `Key = (entity,id)`: the only identity. Names are labels. Duplicate box names are valid.
- `S : Key ⇀ Row`: current authoritative server rows, including tombstones.
- `B : Key ⇀ Row`: server rows durably received by this browser (the base).
- `Q`: ordered local mutations, keyed by `(client_id,client_seq)`, not yet successfully applied or resolved by LWW. A validation rejection is retained here with its reason instead of disappearing.
- `V`: visible working copy. For each key, apply that key's queued mutations to `B` in `client_seq` order. Existing entity stores hold `V`; a new base store holds `B`.
- `P`: locally cached photo bytes, keyed by content SHA-256; separate from metadata.
- `c`: durable read cursor, the last server change actually committed locally.

A box is not a collection serialized into its row:

`items(boxId) = { id | (item,id) ∈ dom(V), V(item,id).box_id = boxId, deleted_at = null }`

Different IDs form a set union. Same-ID changes use whole-row last-write-wins by edit time, then server order. A push response cursor is not a read cursor.

## Normal transition

1. Online: initialize `B=V=S`, set `c`, and enter incremental sync.
2. Offline: one IndexedDB transaction changes `V` and appends to `Q`; `B` is untouched.
3. Reconnect: upload required bytes, push eligible mutations in order, acknowledge only applied/LWW outcomes, then pull from `c`.
4. Each pull page updates `B`, recomputes only affected visible rows from remaining `Q`, and commits `c` in the same IndexedDB transaction.
5. When `Q` is empty and all changes are pulled, `V=S`.

## Concrete cases

| Case | Required result |
|---|---|
| Julian has read through 10; Viki adds item 11; Julian pushes box 12 | Julian still pulls from 10 and receives item 11. Push cursor 12 is ignored (#87). |
| Viki changes Candles offline from 2 to 4 | The visible row changes immediately and the mutation survives reload. Reconnect uploads it, then downloads remote changes. |
| A remote Candles update arrives while Viki's 2→4 edit is queued | Store the remote row in `B`, retain the queued edit and visible value 4. |
| Viki and Julian create boxes named Weihnachten with different IDs | Both boxes remain; no name-based identity or merge. |
| Delete a box, including local item edits | The box and its items become tombstones. Their local item mutations are explicitly resolved as obsolete; no item edit is uploaded into the deleted box. Repair/pull retains those visible tombstones until an explicit box restore revives them. |
| A remote item edit targets an already deleted box | Server rejects it; no live item appears beneath a deleted box. Moving the item to a live box remains possible. |
| Two users edit the same row | Whole-row LWW; the loser is acknowledged and the winner arrives by pull. No CRDT or merge editor. |
| Push times out after commit | Replay the identical mutation; the stored outcome prevents a duplicate. |
| Network/5xx/malformed response | Acknowledge nothing; retain the queue and retry with bounded backoff. |
| Section unique-name validation rejects an edit | Keep the attempted change and reason, show a top-right error, do not hot-retry the same request. A later user edit supersedes it with a new mutation; explicit retry/discard is available. |
| More than 500 changed rows | Apply ordered pages; each page's rows and cursor are atomic. Resume after the last committed page. |
| Repairing an existing browser with a too-high cursor | Fetch one consistent full snapshot and atomically replace `B`, recompute `V` from retained `Q`, publish `max(old_c,read_through)`, and mark repair complete. Missing rows return without clearing site data or queued edits. |
| Repair response fails or is incomplete | Change no live rows, cursor, queue, or repair marker. Retry safely. |
| Blocked/missing/replaced photo | Preserve bytes, metadata, references, and diagnostics; independent edits continue. Same photo ID is retained; metadata uses LWW and bytes remain immutable/content-addressed. |
| New app version | One recovery attempt per retained actionable photo failure for that version; a repeated failure keeps its diagnostic and bytes. |
| Authentication expires | Preserve replica and queue; resume after same-user sign-in. |
| Different user signs in | Existing explicit confirmed switch creates a fresh replica; never merge queues. |
| Multiple tabs | Share IndexedDB and one queue; Web Locks serialize sync. Transactions read current durable state so concurrent UI writes are not overwritten. |
| IndexedDB quota | Report failure; never claim an unpersisted write succeeded. Refuse new photos before writes. |

## App and interface design

### Server

- `PageRows(ctx,db,from)` executes reference selection and full-row reads in one consistent SQLite read transaction. This prevents newer content being returned under an older page position and then missed.
- `HandlePull` retains the existing ordered, maximum-500-row page contract.
- `HandleSnapshot` returns one complete consistent snapshot `{rows,read_through}` in a bounded response when called without a query. It does not paginate or silently truncate. Legacy `?cursor=n` requests receive the same complete rows with `cursor=read_through` and `more=false` during a backend-first rollout. Current household scale is the target; larger streaming snapshots are future work.
- `HandlePush`, its whole-batch transaction, immutable per-mutation outcomes, and LWW remain unchanged. Keep push `cursor` for wire compatibility; new clients ignore it.

### IndexedDB

Add versioned `serverRows`, keyed by a deterministic `entity:id` key and containing `{key,entity,row}`. Existing entity stores remain the visible working copy. `meta` stores the durable cursor and `reconciled-v1` marker, never localStorage.

### TypeScript

- `writeBatch`: existing local-write transaction; appends full-row mutations and updates `V`.
- `applyPushOutcomes(batch,response)`: validates complete outcome coverage, removes applied/LWW mutations, marks validation outcomes rejected, and updates visible rows only where no later intent remains.
- `eligibleMutations(limit,blockedPhotos)`: excludes rejected and blocked work without bypassing an earlier rejected mutation for the same entity.
- `commitPullPage(page)`: validates ordering/cursor; updates base, affected visible rows using remaining queue, and cursor atomically.
- `commitSnapshot(snapshot)`: validates completeness; atomically replaces base, preserves queued visible edits, updates cursor/marker, then normal sync continues.
- `editEntity`: clears a rejected state only as part of the explicit new local write.
- `retryRejected(clientSeq)` / `discardRejected(clientSeq)`: explicit recovery operations; retry returns it to pending, discard restores base plus any remaining intent.
- `SyncCoordinator`: existing `syncNow` orchestration—repair once, upload bytes, push, pull; no independent row/cursor writes.

### UI

Existing pending queue lists rejected mutations with reason, Retry, and confirmed Discard. Existing top-right sync indicator displays persisted errors even when no mutation is eligible for upload. Network failures use backoff; validation failures require user action. New app versions allow the already-specified bounded photo retry.

## Deliberately out of scope

No CRDTs, generic dependency planner, separate draft subsystem, snapshot-token service, event sourcing, production-data rewrite, or 100k-item streaming redesign. #88 barcode recovery and the deferred ingestion/rate-limit investigation remain separate.

GOOD
The normal online/offline/reconnect flow and all concrete cases above have deterministic tests. Remote updates never overwrite queued local edits; a push never advances the read cursor; repair restores existing missing rows without data loss. The implementation remains small and uses the existing server/client architecture.

DONE
- This specification and ADR 0025 accurately describe identity, sets, transitions, errors, photos and repair.
- Server pull and snapshot reads are consistent; snapshot is complete and exposes `read_through`.
- Browser base/working-copy separation, atomic pull commits, validated acknowledgements/rejections and one-time repair are implemented.
- Rejected edits are visible and explicitly recoverable; existing photo/session/tab/version behavior is retained.
- Focused regressions and full repository checks pass; independent review traces every matrix row to a test.

PROOF
Focused Go/Vitest tests for every matrix row; full Go tests/vet, Vitest, build/TypeScript, affected and full sequential Playwright, Compose smoke, Helm checks, and independent review. No production mutation, release or deployment is authorized by this design alone.
