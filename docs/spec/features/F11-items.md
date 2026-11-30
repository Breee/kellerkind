# F11 — Items in a box

Phase: 3. Depends: F08. [data-model.md](../data-model.md) KK-DM-06.

## Requirements

- F11-01 Add item: name required, quantity default 1, unit default `pcs`. Add opens the add sheet of [F20](F20-item-types.md), which stays open for the next item. Edit opens a modal sheet (bottom sheet on a phone) with the fields of the box's item type; Escape, Cancel and the backdrop close it.
- F11-02 Tap an item row to edit. Reorder in box is in the item sheet. Delete (tombstone) is in the item sheet and as a bin button on each row; the row button asks for a confirm in a modal.
- F11-03 Move to another box (picker in the item sheet).
- F11-04 Quantity stepper ±, direct edit. 0 allowed.
- F11-05 Units: `pcs|g|kg|ml|l|pack` + custom ≤16.
- F11-06 Box page lists items with qty+unit, expiry dot if F12, thumbnail if F13, and a second line with the type fields that are set (size, person, season, tag, kind, opened). Items just added are highlighted.
- F11-07 Duplicate name in the same box allowed (two bags of flour).

## Offline

Full.

## Edge cases

- Move to a box that is tombstoned on the other device: LWW; if the box stays dead, item is in a deleted box and hidden until restore.
- Custom unit is stored as typed; no i18n of unit names the user invented.

## GOOD

Add "Hafermilch × 2" in three taps while the fridge door is open.

## DONE

- [ ] CRUD + move + reorder, offline then sync
- [ ] qty 0 remains listed
