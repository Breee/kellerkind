# F23 Box icon view

Inspired by the Bring! shopping list app: items can be shown as large tiles with an icon and a label, next to the plain list.

- F23-01 Each box has a view switch: "Liste" (current list) and "Kacheln" (icon tiles). The choice is stored per user and per device.
- F23-02 A tile shows an icon, the item name and the quantity. Tap opens the item, as in the list view.
- F23-03 Icons come from the bundled set in `web/public/icons/` (826 SVGs, `fill="currentColor"`, 24×24). Each item type (F20) has a default icon: pantry → `type_pantry.svg`, freezer → `type_freezer.svg`, clothes → `type_clothes.svg`, things → `type_things.svg`, supplies → `type_supplies.svg`. An item without a known type, or an item name with no matching icon, uses `generic_item.svg`.
- F23-04 The user can pick a different icon for an item. The choice is stored with the item and synced like other item fields.
- F23-05 Tiles reflow on narrow and wide screens. The view works offline.
- F23-06 Search and compartments (F22) keep working in tile view; compartments group the tiles. Moving an item between compartments by drag and drop works in list view only; in tile view use the item's edit sheet.

## Known limits

- Icons are matched to names by a keyword list (German and English). Names outside the list fall back to the type icon until the user picks one (F23-04).

## Data

`items.icon` (migration 010): file name from `web/public/icons` without `.svg`, at most 64 characters. `''` = automatic: the name suggestion, then the type icon. Synced like every item field and works offline.
