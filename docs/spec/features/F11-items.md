# F11 — Items in a box

Phase: 3. Depends: F08. [data-model.md](../data-model.md) KK-DM-06.

## Requirements

- F11-01 Add item: name required, quantity default 1, unit default `pcs`.
- F11-02 Edit, reorder in box, delete (tombstone).
- F11-03 Move to another box (picker).
- F11-04 Quantity stepper ±, direct edit. 0 allowed.
- F11-05 Units: `pcs|g|kg|ml|l|pack` + custom ≤16.
- F11-06 Box page lists items with qty+unit, expiry dot if F12, thumbnail if F13.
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
