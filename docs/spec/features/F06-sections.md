# F06 — Custom sections

Phase: 3. Depends: F01, sync PoC. [data-model.md](../data-model.md) KK-DM-02.

## Requirements

- F06-01 Seed four sections on empty DB (locale of default): Food, Freezer, Clothes, Camping. The German UI calls a section "Kategorie" (plural "Kategorien"); the word "Abschnitt" is not used.
- F06-02 Member CRUD in the settings screen (`/more/settings`, Kategorien card; [ui.md](../ui.md)): name, icon (folded picker with named symbols as in F08-01; a section always has one, default `package`), color, sort (reorder), item type (select, [F20](F20-item-types.md)).
- F06-03 A section row shows edit and a "more" button ([ui.md](../ui.md) KK-UI-08). The sheet behind it has: move up, move down, archive / show again, delete. Archive / unarchive. Archived hidden from create-box picker, still visible on old boxes as muted pill.
- F06-04 Delete only if no live boxes; else `409` and UI says archive instead.
- F06-05 Unique name among non-deleted.
- F06-06 Boxes list filter chips include all non-archived sections plus "All".
- F06-07 Writes go through the mutation queue (entity `section`).

## Offline

Full CRUD on replica.

## Edge cases

- Two devices create "Food" offline: LWW + unique check on apply; loser gets a toast and is renamed `Food (2)` by the server? **No** — server rejects the later upsert with `conflict` in the push response; client must pick a new name. Document in F17.

## GOOD

Camping gear is not mixed with flour. Adding "Tools" is a 10-second task.

## DONE

- [ ] Seed present
- [ ] Create/rename/archive/reorder offline then sync
- [ ] Delete blocked when a box exists
