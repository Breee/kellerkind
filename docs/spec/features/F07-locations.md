# F07 — Location tree

Phase: 3. [data-model.md](../data-model.md) KK-DM-03. ADR [0009](../../adr/0009-rich-items.md).

## Requirements

- F07-01 Tree of locations, kinds `site|room|furniture|stack|position`, max depth 4, unique name among siblings. A stack (boxes on top of each other, F19-19) has no sub-locations.
- F07-02 Places are added, renamed, moved and deleted on the places screen `/plan` and on the plans (F19-05, F19-07, F19-22, F19-26). There is no separate tree editor, and siblings have no order of their own.
- F07-03 Deleting a place also deletes the places inside it. Its boxes, and the boxes of the places inside it, move to the parent place (no parent: no place). Before it deletes, the app says how many places go and where how many boxes move, and asks to confirm in a dialog. The server still rejects a delete of a place that has live children or boxes; the device sends the moves and deletes in the order that satisfies it.
- F07-04 Box form: path picker (sheet on phone), step by step: the top places (house, cellar …), then the chosen place. A room with a plan is shown from above; tapping a shelf shows it from the front; tapping a compartment chooses it (F19-14). A place without children is chosen with one tap; "Hier ablegen" chooses the place shown. Back goes up one level. Null = "Unknown".
- F07-05 Display path `Keller / Regal 2 / Links`. On the location sheet, the places screen, in search and on the box page a place or path carries the icon of its kind, the same one as on the plan (F19-20): house, room, shelf, cabinet, freezer, stack, compartment. The location sheet also shows the word of the kind beside the name; elsewhere the word is the icon's accessible name.
- F07-06 No cycle on parent change.
- F07-07 Writes via mutations (entity `location`).

## Offline

Full.

## Edge cases

- Rename a parent: paths on boxes update (computed, not stored).
- Two devices add the same sibling name offline: later push `conflict`; client must rename.

## GOOD

Search result "Hafermilch → Karton 12 → Keller / Regal 2 / Links" is enough to walk there.

## DONE

- [x] Depth 5 rejected
- [x] Cycle rejected
- [x] Delete removes the places inside and moves the boxes to the parent (unit + e2e)
- [x] Path shown on box page

## Implementation note

F07-04 is a bottom sheet on the phone (`LocationPicker`), not a `<select>`; paths stay computed from the tree.
