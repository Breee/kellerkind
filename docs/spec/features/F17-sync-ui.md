# F17 — Sync UI

Phase: 3 (ships with first inventory writes). [sync.md](../sync.md).

## Requirements

- F17-01 Top bar: Online (lime dot) / Offline (mute pill). Pending count if queue > 0.
- F17-02 Pull on: app focus, `online` event, every 60s while visible and online.
- F17-03 Push on: mutation, debounce 500 ms, and the same triggers as pull.
- F17-04 Session expired (server 401): login screen, queue preserved and pushed after sign-in. Offline without network: replica stays open.
- F17-05 Conflict toast with winner's display name (F06 unique-name conflict: ask for a new name). A server-rejected change leaves the local row intact, displays the exact server reason, and does not block later queued changes. Error details are selectable, durable across reloads until dismissed, and have a copy button; they contain no credentials or mutation payloads.
- F17-06 409 app_version: sticky banner, stop retry until reload after update.
- F17-07 IndexedDB quota: refuse photos first, then writes; banner.
- F17-10 A blocked photo remains in the pending queue with its sanitized, durable diagnostic (request ID, HTTP status/code, server message, photo ID and SHA-256). Suggested fixes, a copy button, and Retry / Replace / Discard actions are available. Discard confirms that only the photo is removed. Replacement and discard atomically rewrite affected local rows and queued references without dropping unrelated edits. Explicit Retry sanitizes legacy WebKit-processed JPEGs and atomically updates their SHA-256, bytes and queued payload before upload, retaining their ID, references, old local bytes and unrelated edits.
- F17-08 Switching user on the same browser: confirm, wipe replica, full snapshot. The confirm writes the current user's id, not the previous account's.
- F17-11 The top-right sync indicator distinguishes errors from healthy/pending/offline states even when no mutation is queued. Transport errors retry with backoff. After a new app version activates, each retained actionable photo failure gets one automatic recovery attempt for that version; a repeated failure keeps its diagnostic and data.
- F17-12 Barcode lookup recovery (F14-09) is separate from sync errors and queued mutations. It never discards or rewrites an inventory mutation. A user name entered while a lookup is in flight wins over that lookup; only a current request for the same open item/barcode may fill or offer its name. Unavailable and not-found results preserve the barcode and permit an explicit new lookup or manual name.

## Offline

Banner always truthful. `navigator.onLine` is a hint; a failed push also marks "offline/degraded".

## Edge cases

- Two tabs same profile: one queue; both show the same pending count (storage events or a shared worker — PoC).
- Clock jumped forward: clamp as [sync.md](../sync.md) KK-SYNC-08.

## GOOD

You never wonder whether the other phone has the new item. Pending is visible. Nothing vanishes on 401.

## DONE

- [ ] Playwright: offline create item, go online, second context sees it
- [ ] 401 keeps queue (assert IndexedDB count)
- [ ] Conflict toast fixture
