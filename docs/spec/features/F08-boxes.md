# F08 — Boxes

Phase: 3. Depends: F06, F09. [data-model.md](../data-model.md) KK-DM-05.

## Requirements

- F08-01 Create box: allocates a code if none given; optional name, section, location, notes, photo. The form opens as a modal sheet. Save and cancel stay at the bottom edge of the sheet while the form scrolls, so a box is made with a name and save without scrolling. The symbol is folded: the form shows the current symbol and "Ändern" / "Change", which opens the list; choosing one folds it again. Every symbol has a name in German and English (also in the section form, F06-02).
- F08-02 `/boxes` grid: photo or QR glyph, name or code, item count, section pill. Filter section, location, search name/code.
- F08-03 `/boxes/$id` and `/b/$code` show the same box view, in this order: section and code, name, location, notes, photo, items, label (QR, print, replace), delete.
- F08-04 Edit name, section, location, notes, photo in a modal sheet.
- F08-05 Delete: tombstone box + items; scan says "Box gelöscht" and offers restore (upsert revival) for 90 days.
- F08-06 Empty name displays the code as title.
- F08-07 Item count on cards is live replica data.
- F08-09 A box may carry an icon, picked from a fixed set in the box form (tap the active one to clear). It shows on the grid card when there is no photo, on the box page next to the section, and in search results.

## Offline

Full, including create (ULID + code from local unused stock or locally generated code that push inserts).

Local code generation: client may create a code (word slug, F09-08) and upsert `code` then `box`. Collision on push: retry with a new code, remap the box, toast. **PoC** in `01-offline-replica`.

## Edge cases

- Delete then restore: items return with the box (tombstones revived if their `deleted_at` matched the box delete). If an item was deleted earlier on its own, it stays deleted.
- Filter "unknown location" is a first-class chip.

## GOOD

Creating a box in the cellar does not wait for Wi‑Fi.

## DONE

- [ ] Create/edit/delete/restore
- [ ] Offline create appears on second device after sync
- [ ] `/b/{code}` and `/boxes/{id}` match
