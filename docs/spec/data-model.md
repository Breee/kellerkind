# Data model

Related: [sync.md](sync.md), [api.md](api.md). ADR [0010](../adr/0010-lww-per-entity.md).

All syncable rows use a client-generated **ULID** as `id` so a phone can create them with no server. Server-only tables (sessions, setup tokens, rate limits) use integer keys.

Every syncable row has:

| Column | Type | Rule |
|---|---|---|
| `id` | ULID text | Immutable. |
| `updated_at` | RFC3339 UTC | Client time of last user edit. Ties broken by `server_seq`; timestamps beyond server now + 5 min are clamped to server now. |
| `updated_by` | user ULID | Who last edited. Rows created by the server itself use the fixed system actor ULID `00000000000000000000000000`. |
| `server_seq` | integer | Server monotonic per installation. `0` until first push. |
| `deleted_at` | RFC3339 or null | Tombstone. Row stays until compaction. |

## KK-DM-01 — users (syncable: no)

Not in the inventory replica. Auth only.

| Column | Rule |
|---|---|
| `id` | ULID |
| `username` | unique, 3–32, `[a-z0-9._-]` |
| `display_name` | 1–80 |
| `role` | `admin` \| `member` |
| `password_hash` | argon2id, nullable if passkey-only |
| `active` | bool |
| `locale` | `de` \| `en` |
| `created_at` | server time |

Invariants:

- At least one active `admin`. The last admin cannot be deactivated or deleted.
- Username is case-insensitive unique.

## KK-DM-02 — sections

| Column | Rule |
|---|---|
| `name` | 1–40, unique among non-deleted |
| `slug` | unique among non-deleted, from name |
| `icon` | lucide name, default `package` |
| `color` | hex, default from palette |
| `sort` | integer |
| `archived_at` | null = shown in pickers |
| `item_type` | `pantry` \| `freezer` \| `clothes` \| `things` \| `supplies`, default `things` ([F20](features/F20-item-types.md)) |

Seeded once per installation (tracked by an instance flag, not by row count): Food (pantry), Freezer (freezer), Clothes (clothes), Camping (things) in `DEFAULT_LOCALE`. Deleting all sections does not re-seed them. Seed rows use the fixed system actor ULID.

A box may point at a deleted/archived section; UI shows "Archived" and still opens.

## KK-DM-03 — locations

Tree.

| Column | Rule |
|---|---|
| `parent_id` | null = root, else a **live** (non-deleted) location, no cycles |
| `name` | 1–40, unique among siblings |
| `kind` | `site` \| `room` \| `furniture` \| `stack` \| `position`; a `stack` cannot be a parent |
| `icon` | empty (shelf), `cabinet` or `freezer`; only for `furniture`; what the block is drawn as on the room plan |
| `sort` | integer |
| `plan_x`, `plan_y` | integers ≥ 0: column and row of the block on the plan of the parent (F19) |
| `plan_w`, `plan_h` | integers ≥ 0. `plan_w` 0 = not on the plan, then all four are 0. Else the block lies inside the grid of the parent |
| `grid_w`, `grid_h` | integers, 0 or 1–24: size of a room in cells (F19-03, ADR 0019). 0 = 12 × 12. Always 0 for other kinds. A room cannot be smaller than the blocks of its children |

Max depth 4. Path is computed, not stored (`Keller / Shelf 2 / Left`).

A box may have `location_id` null (location unknown).

## KK-DM-04 — codes

The public QR payload id.

| Column | Rule |
|---|---|
| `code` | 3–32 chars, upper case, `^[A-Z0-9]+(-[A-Z0-9]+)*$` (letters, digits, single hyphens), unique. Generated codes are `WORD-WORD-NNN` (ADR 0015); older 10-char codes stay valid |
| `box_id` | null = unused (blank stock), else the box |
| `batch_id` | print batch, nullable |
| `created_at` | |

Invariants:

- A box has exactly one current code.
- Reassigning a code to another box is forbidden. Damaged label → new code on the same box; old code redirects to the box until explicitly retired.
- Retired code: `box_id` stays, `retired_at` set; scan still opens the box and says the label was replaced.

Alphabet: `0123456789ABCDEFGHJKMNPQRSTVWXYZ`. QR content: `{BASE_URL}/b/{code}`.

## KK-DM-05 — boxes

| Column | Rule |
|---|---|
| `name` | 1–80, default empty until first edit; empty displays the code |
| `section_id` | null allowed |
| `location_id` | null allowed |
| `placed_at` | empty or RFC 3339 UTC; set by the device when `location_id` changes; orders the boxes of a stack (ADR 0018) |
| `notes` | 0–2000 |
| `icon` | lucide icon name, 0–64 chars, empty = default glyph |
| `item_type` | empty or an item type; only used while the box has no section |
| `photo_id` | null or photos.id |

## KK-DM-06 — items

| Column | Rule |
|---|---|
| `box_id` | required |
| `name` | 1–80 |
| `quantity` | decimal ≥ 0, default 1 |
| `unit` | `pcs` \| `g` \| `kg` \| `ml` \| `l` \| `pack` \| free text ≤ 16 |
| `expiry` | date or null |
| `barcode` | digits, EAN-8/13 or UPC-A, or null |
| `product_name` | cached lookup, nullable |
| `notes` | 0–2000 |
| `photo_id` | null or photos.id |
| `sort` | integer in the box |
| `size`, `person`, `season`, `kind`, `tag` | text 0–40, default empty; which ones a form shows depends on the item's `item_type` |
| `frozen_on` | date or null |
| `opened` | boolean, default false |
| `item_type` | `pantry` \| `freezer` \| `clothes` \| `things` \| `supplies` \| empty; empty follows the box's type ([ADR 0021](../adr/0021-item-type-per-item.md)) |

Moving an item is changing `box_id`. Quantity 0 is allowed (empty pack kept for the barcode).

## KK-DM-07 — photos (meta, syncable)

| Column | Rule |
|---|---|
| `sha256` | hex, content address |
| `mime` | `image/jpeg` only in v1; stored bytes equal uploaded bytes (no re-encode) |
| `width`, `height` | pixels after ingest |
| `bytes` | size after ingest |
| `local_only` | client flag: blob not yet on server |

Blob bytes live in IndexedDB (client) and `photos/{sha256}.jpg` (server). Max 8 MB upload. The client strips EXIF and downscales the longest side to 1600 px before upload (PoC 04); the server only validates JPEG decode, no EXIF APP1 segment and longest side ≤ 1600 px, and refuses anything else with `400 invalid`. It never re-encodes or modifies the bytes.

## KK-DM-08 — mutations (server log + client queue)

| Column | Rule |
|---|---|
| `client_id` | ULID of the device replica |
| `client_seq` | monotonic per client |
| `entity` | `section` \| `location` \| `code` \| `box` \| `item` \| `photo` |
| `entity_id` | ULID |
| `op` | `upsert` \| `delete` |
| `payload` | JSON of the row (without `server_seq`) |
| `occurred_at` | client time of the edit |
| `actor_id` | user ULID from the pushing session; a client-sent value is ignored |
| `applied_seq` | server_seq assigned, null for a rejected mutation |
| `reason`, `winner_updated_at`, `winner_by`, `message` | persisted rejection outcome, so a replay answers with the same conflict and actionable reason |

Primary key on server: `(client_id, client_seq)` — push is idempotent.

## KK-DM-09 — auth tables (server only)

Copied in behaviour from Wedwise, not byte-for-byte:

- `sessions` — id, user_id, user_agent, created_at, last_seen, idle/max age
- `setup_tokens` — token_hash, user_id, expires_at, consumed_at
- `webauthn_credentials` — user_id, credential_id, public_key, name
- `totp` — user_id, encrypted secret, confirmed_at
- `recovery_codes` — hashes, shown once
- `login_attempts` — lockout

No guest role. No device-code table in v1.

## KK-DM-10 — instance

Single row:

| Column | Rule |
|---|---|
| `household_name` | default `Kellerkind` |
| `default_locale` | `de` \| `en` |
| `sync_cut` | last compaction `server_seq` |

## KK-DM-11 — delete rules

| Delete | Effect |
|---|---|
| Item | Tombstone. |
| Box | Tombstone box; tombstone its items; code stays, scan shows "Box deleted". |
| Section | Archive preferred. Hard delete only if no live boxes; else reject. |
| Location | Reject if children or live boxes; else tombstone. |
| Photo | Allowed when no live box/item references it. |
| User | Admin only; last admin forbidden; sessions die. Inventory rows keep `updated_by`. |

## KK-DM-12 — limits (v1)

| Thing | Limit |
|---|---|
| Boxes | 10_000 |
| Items | 100_000 |
| Photos | 5_000, 8 MB original each |
| Sections | 50 |
| Locations | 500 |
| Members | 20 |
| Pending mutations on one device | 10_000 |
