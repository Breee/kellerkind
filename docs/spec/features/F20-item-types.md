# F20 — Item types and the add sheet

Phase: 4. Depends: F06, F11, F12, F13, F14. ADR [0016](../../adr/0016-item-types.md). [data-model.md](../data-model.md) KK-DM-02, KK-DM-05, KK-DM-06.

A cellar holds very different things. Tins need a barcode and a date, a winter jacket needs a photo and a size. The item type decides which add form opens, and the add sheet stays open so a whole box is filled in one go.

## Requirements

- F20-01 Five item types:

  | Type | For | Add form |
  |---|---|---|
  | `pantry` (Vorrat) | tins, pasta, preserves, drinks | barcode scan first, count, best-before |
  | `freezer` (Tiefkühl) | chest freezer | as pantry, plus frozen-on (default today) and kind |
  | `clothes` (Kleidung) | clothes, shoes, linen | photo first, name, size (free text, no preset chips), for whom, season; no barcode, no date |
  | `things` (Gegenstände) | dishes, decoration, camping, tools, toys | photo first, name, count, tag; no barcode, no date |
  | `supplies` (Verbrauch) | paint, cleaning, batteries | name, count, opened yes/no, optional date, barcode optional |

- F20-02 Each item has its own item type (`item.item_type`); one box can hold jam and socks. The box's type is only the default for a new item: every section has one item type (default `things`), the section of a box decides it, and a box without a section asks once ("Was kommt in diese Box?", five tiles) and stores the answer in `box.item_type`. The add sheet shows the five types as chips above the form; picking one switches the type-specific fields for the next item and keeps name, count, notes and photo. An item without its own type (added before [ADR 0021](../../adr/0021-item-type-per-item.md)) follows the box's type.
- F20-03 The add sheet stays open. "Speichern" (photo-first types: "Nächstes") saves the item and clears the form for the next one. Saved items are listed at the top, each with Undo. "Fertig" saves a filled form, closes the sheet, and the box page highlights the new items.
- F20-04 Pantry, freezer and supplies have a switch at the top: scan or type (freezer and supplies: "Ohne Barcode"). The device remembers the choice; first time is scan. Scan keeps the camera on. Each decoded barcode opens a review modal "Gescannt – prüfen und hinzufügen" with name (or "Name folgt"), count −/+ and the date; the scanner pauses while it is open. "Hinzufügen" saves the item and shows a checkmark "Hinzugefügt". Then the modal asks "Noch einen Artikel hinzufügen?": "Weiteren hinzufügen" opens the next review, "Fertig" closes the add sheet (saving nothing more). Dismissing the modal with × adds nothing. A code that stays in view opens the review once, not once per frame; it must leave the view for 3 s to count again. Each scan vibrates and flashes.
- F20-05 Date for these three types: a date field plus chips "kein Datum", "+6 Mon.", "+1 Jahr". The date is asked for every item; "kein Datum" is the default.
- F20-06 Freezer without barcode: six kind tiles (meat, fish, vegetables/fruit, cooked meal, bread, other). Picking one suggests best-by = frozen-on + 4 / 3 / 10 / 3 / 3 / 6 months. These are quality windows, not safety limits; the date stays editable.
- F20-07 Only the essential fields show. "Mehr" opens unit, notes, typed barcode and (for types that are not photo-first) photo.
- F20-08 Saving a product that is already in the box with the same barcode and the same date adds to its quantity. A different date makes a separate item.
- F20-09 Remembered barcodes: a barcode that the household has named before names the new item at once, offline too. The source is the newest item with that barcode and a real name, deleted items included. No extra table.
- F20-14 A scanned barcode opens its guided review immediately. Before the add fields it answers **what is it**: editable household name, localized Open Food Facts name and a product-page link only on a successful lookup, otherwise a not-found/unavailable/offline status. Missing or failed lookup leaves the name editable; a late response never replaces typed text. **Do I already have it** lists every stored occurrence's box, location path and quantity, including zero-quantity rows. Adding keeps the current type-specific quantity/expiry fields and next-step choice. The shared review component is also used by F24 Cellar-Shopping.
- F20-10 The name field has no suggestion list. A search button next to it lists up to five items whose name contains the typed text, each with quantity, box and place ("Kichererbsen (2) liegt in Regal links"), and the hint that there may still be room; no hit says so. The box name is a link that opens that box and closes the add sheet. A hit in the box being filled is marked "this box" and is not a link. Typing again hides the list. Tag and "for whom" suggest values already used in the household; "for whom" is prefilled with the last one used on the device.
- F20-11 Editing an item shows the fields of that item's type and the same type chips; picking another chip changes the item's type. No type hides data: fields of another type keep their value.
- F20-12 Not stored: price, warranty, serial numbers.
- F20-13 A box may have compartments and an item may name one of them ([F22](F22-compartments.md)).

## Offline

Full. Names of unknown barcodes arrive after reconnect (F14-09).

## Edge cases

- The section of a box changes to another type: items keep all values and their own type; the add sheet defaults to the new type, items without their own type follow it.
- A box gets a section after it answered the type question: the section wins.
- Undo of an item that was merged into an existing one (F20-08) takes the added quantity away again.
- Month arithmetic at the end of a month: 31 January + 1 month is the last day of February.
- Camera denied: the sheet falls back to typing.

## GOOD

A shopping bag of twelve tins is in the box in under a minute, each with a date, without touching the keyboard. A jacket is one photo and three taps.

## DONE

- [x] Section type select; box without section asks once
- [x] Sheet stays open, Undo, Fertig, new rows highlighted
- [x] Scan review modal: count, date, checkmark "Added", add another or done (fake camera)
- [x] Freezer kind suggests the date
- [x] Clothes: size, for whom, season; no barcode, no date
- [x] Supplies: opened
- [x] Known barcode names the item offline
- [ ] Checked on a real phone
