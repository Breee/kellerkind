# F22 — Compartments in a box

Phase: 4. Depends: F08 (boxes), F20 (item types). [data-model.md](../data-model.md) KK-DM-05, KK-DM-06.

A deep freezer has several compartments (drawers, baskets, sections). A box can name them directly, and each item can say which one it is in. This is a plain list on the box, not a place on the room plan (that is F19 shelves).

## Requirements

- F22-01 A box has an optional list of compartments: 0 to 12 names, each 1 to 40 characters, unique within the box. Stored as a JSON array on the box (`boxes.compartments`, default `[]`).
- F22-02 The box form has a "Fächer" / "Compartments" section: add a name, edit it, remove it. Saving the box saves the list.
- F22-03 An item has an optional compartment (`items.compartment`): '' = none, else one of its box's compartment names. The item sheet shows a compartment select only when the box has compartments.
- F22-04 The item row shows the compartment first, before the other details.
- F22-05 Removing or renaming a compartment on the box does not rewrite items. An item whose compartment no longer exists keeps the text until the user changes it (the select then shows "No compartment").
- F22-06 The server validates the list (at most 12 names, 1 to 40 characters, no duplicates) and the item compartment (at most 40 characters). Invalid data is refused with `400 invalid`.

## Offline

Full. Compartments are part of the box and item rows and sync like any other field.

## Edge cases

- A box with no compartments hides the select; items keep an empty compartment.
- Duplicate names with different case are different names.

## GOOD

The freezer "Eisfach" has the compartments "Fach 1" and "Schublade". The fish goes in "Schublade", the peas in "Fach 1", and the box page shows which is which.

## DONE

- [ ] Box form edits compartments (tests: `compartments.test.ts`)
- [ ] Item sheet selects a compartment of its box
- [ ] Server rejects more than 12 compartments or duplicates (tests: `internal/inventory`)
- [ ] e2e: a freezer with two compartments; an item goes into one and shows it

## Moving items (#81)
- F22-07 In the list view an item can be dragged onto a compartment group. Touch works too: press and hold the row's grip, then drag. Scrolling a row without the grip still scrolls.
- F22-08 Multiselect: a checkbox on each row selects it. With one or more selected, a bar shows "N ausgewählt" and a compartment picker that moves all selected items together. "Auswahl aufheben" clears the selection.
- F22-09 No move dropdown per row. The checkbox and the selection bar (F22-08) are the keyboard and screen-reader path; the edit sheet can also change the compartment.
- F22-10 Moving several items is one local write per item, queued like any other edit, and works offline.
