# F19 — Plan

Phase: 5. [data-model.md](../data-model.md) KK-DM-03. ADR [0017](../../adr/0017-plan-is-a-grid-of-blocks.md), [0020](../../adr/0020-a-block-opens-a-sheet.md). PoC `pocs/07-plan-grid/`.

A plan shows where things stand. It is a grid, and the things are blocks on it. There is no free drawing.

## Requirements

- F19-01 Every room and piece of furniture has one plan. The plan shows its direct children as blocks; without children it is empty and children can be added on it. A site (building) has no plan; it groups its rooms.
- F19-02 The view follows the kind of the location: a room is seen from above ("from above"), a piece of furniture is seen from the front ("from the front"). A position has no plan.
- F19-03 A plan is a grid of cells. A room has a size in cells, 1 to 24 wide and 1 to 24 deep; a room without a size is 12 × 12. A piece of furniture is always 12 × 12. A block has a column, a row, a width and a height in whole cells, and at least 1 × 1. A block stays inside the grid of its parent.
- F19-27 The room's own sheet sets the size of the room: cells wide and cells deep, each with a minus and a plus button. The plan and the room minimap (F19-18) are drawn in that proportion, with square cells. A size that would leave a block outside the room is refused, on the device and on the server; the app says to move the blocks first.
- F19-04 A block shows the name of the location and the number of live boxes in it, including the boxes of the locations below it.
- F19-05 `/plan` is the one screen for places ("Orte"; "More" links to it, there is no other editor). It lists every building with its rooms; a room opens its plan `/plan/$id`. Under each building "Add room" asks only a name; "Add another building" asks only a name. A building is renamed and deleted (F07-03) at its heading. Nobody chooses a kind or a parent: a building holds rooms, a room holds what is put on its plan, a shelf holds its compartments.
- F19-25 Without any place the screen shows three steps: name the room, put in a shelf, say how big it is. The first room gets a building named "Zuhause" / "Home" by itself and opens in edit mode. An empty room plan in edit mode says to put in a shelf; a shelf without compartments says so in its sheet, and in edit mode the sheet asks for its size first.
- F19-26 Edit mode of a room plan keeps the room itself in one sheet behind a button in the plan header: rename, size (F19-27) and delete (F07-03, then back to `/plan`). A selected block's sheet moves it to another room of the household (only offered when there is another room); it arrives there off the plan, as a chip. Nothing of the room or of a block is listed under the plan.
- F19-06 A tap on a block opens its sheet, in view mode and in edit mode, and the block stays selected after the sheet closes so the keys still work. A shelf, cabinet or freezer is shown from the front in its sheet. A stack shows its boxes as a pile, top box first, each a link to its box; any other block lists its boxes as links. Where a block's own plan is a page, the box page links to it (F19-16).
- F19-07 Edit mode of a plan from above (a button on the plan):
  - Drag a block with the finger to move it. Drag its corner handle to change its size. Both snap to cells. There are no other move or size controls. A drag selects the block it moved and does not open its sheet.
  - Blocks do not overlap. A move or a size that would overlap or leave the grid is not applied.
  - The selected block is renamed in its sheet, where it is also taken off the plan and deleted (F07-03), and moved to another room (F19-26). Each of these closes the sheet.
  - Children that are not on the plan are listed as chips next to the plan: tap a chip, then a free cell, and the block is placed there, 2 × 2, or smaller if there is not enough room.
  - New places come from the palette (F19-22).
  - A shelf from the front has none of this (F19-13, F19-21).
- F19-08 The box page shows "Show on plan" if the location of the box, or one above it, is on a plan. It opens the plan of the parent with that block selected.
- F19-09 Blocks use the app style: the selected block is lime, other blocks are dark cards with a lime border when they hold boxes.
- F19-10 Writes go through mutations (entity `location`). Deleting a location takes its block away.
- F19-11 All texts in German and English.
- F19-16 A room plan shows a shelf, cabinet or freezer from the front in a sheet when its block is tapped, in view mode and in edit mode. The sheet has one way out, close. It follows the mode of the room: opened in edit mode it is editable, with the size question above the front view (F19-13). The shelf also keeps its own page (`/plan/$id`), which the box page links to. A plan in a sheet has no edit button of its own.
- F19-17 A shelf whose compartments were made before plans existed (1 to 12 compartments, none with a block) shows them stacked from top to bottom in their order, each as wide as the shelf. This holds on the shelf plan, in the location picker and for "Show on plan". Nothing is stored until the size is set (F19-13).
- F19-18 Under its place the box page, and the box form under the chosen place, show two minimaps side by side: the room from above with only the outlines of its blocks and the shelf (or other block) of the box filled lime, and that shelf from the front with only its compartments and the compartment of the box filled lime. They show no boxes and no names inside; the caption under each names room and shelf, and the compartment. They are not links: "Show on plan" is the detail view. A minimap is left out when there is no block for it.
- F19-19 A stack (kind `stack`) is a spot where boxes stand on top of each other. It has no size, no compartments and no sub-locations; it grows with its boxes. A box that is put into a stack goes on top: the order is the time the box got its place (`placed_at`), oldest at the bottom. Taking a box out lets the others move down.
  - A stack never asks for a size (F19-12).
  - In its sheet a stack shows its boxes as a pile from the front, top box first, each a link to its box.
  - Under its place the box page and the box form show the room minimap with the stack marked, and a pile minimap with the box marked and "n. von oben" (F19-18).
- F19-20 On a room plan every block carries an icon for what it is: shelf, cabinet ("Schrank"), freezer ("Tiefkühltruhe") or stack, so they can be told apart without reading. Shelf, cabinet and freezer are all kind `furniture` and work the same (size, compartments, front view); the choice is stored as `icon`.
- F19-12 A shelf is an even grid of compartments: so many side by side, so many on top of each other, 1–12 each. The compartments are positions named "Fach 1", "Fach 2" … ("Compartment N" in English), numbered left to right, top to bottom, and fill the shelf's plan (cell edges at round(i · 12 / n)). A shelf is asked its size in its sheet (F19-13, F19-16). It is not asked where a shelf could have no children (lowest level).
- F19-13 Edit mode of a shelf from the front is one question: "How big is the shelf?" (side by side × on top of each other, with a preview) and "Apply". It stands above the front view, in the sheet and on the shelf's own page. Compartments are not moved, resized, added or renamed by hand. Applying makes the shelf exactly that grid: the compartments it has keep their boxes and take the first cells (in the order they have on the plan, those without a block after them), further cells get new compartments, and all are named "Fach 1" … "Fach n" in order. Compartments that no longer fit are deleted; their boxes move to the shelf itself and are shown under the shelf as "Unsortiert" until someone puts them into a compartment. The text under the size says how many compartments go.
- F19-14 Location picker (F07-04): a room with a plan is shown from above inside the sheet, the block holding the box marked. Tapping a shelf that has compartments shows the shelf from the front inside the sheet. Tapping a compartment chooses it; "Ganzes Regal" chooses the shelf itself; children that are not on the plan are offered as chips; back goes up one level. The sheet opens on the shelf the box is in, with its compartment marked.
- F19-21 In edit mode of a shelf from the front a box is dragged with the finger from one compartment into another, or to and from "Unsortiert". A compartment shows all its boxes whole (F19-15), so every box can be reached and dragged. The drop sets the place of the box (and `placed_at`). Outside edit mode the boxes in "Unsortiert" are links, and so are the boxes in the compartments of a plan.
- F19-22 Edit mode of a room plan has a palette with four tiles, each an icon and a word: shelf, cabinet, freezer, stack. Drag a tile onto the plan, or tap it and then tap a free cell: the place is created there (2 × 2, or smaller if there is not enough room) with a name of its own ("Regal", "Regal 2" …), which can be changed in its sheet. Nothing opens after that: the new place stays selected on the plan, its sheet stays closed. Its size is set in its sheet (F19-13). From 1024 px the palette stands beside the plan; on the phone it stands under the plan, with one short sentence on how to use it.
- F19-23 Keyboard, in edit mode of a plan from above, with a block selected and no text field in focus: the arrow keys move the block one cell (the size is changed with the corner handle only), Delete or Backspace deletes it (a dialog says what happens and asks first, F07-03), Ctrl/Cmd + Z takes back the last move, size change or take-off (not a delete), Escape cancels what is being asked, added or placed, else clears the selection. A step that would overlap or leave the grid is not applied. The selection and its keys survive closing the block's sheet. The edit mode lists these keys beside the plan from 1024 px.
- F19-24 In edit mode several things can be picked together with the mouse. On a plan from above, dragging on empty floor draws a frame and picks every block it touches; Shift, Ctrl or Cmd + click adds or removes one block. Dragging one picked block moves all of them, and so do the arrow keys; the move happens only if all of them fit. Delete deletes all of them after the dialog, "take off the plan" takes all off, Ctrl/Cmd + Z takes a group move back as one step, Escape clears the pick. A group is not resized. On a shelf from the front the frame, or Shift, Ctrl or Cmd + click, picks boxes (those shown in the compartments and in "Unsortiert"); dragging one of them drops all into the compartment or "Unsortiert". Touch works as before, one thing at a time: a finger on a block drags it, a finger on free floor scrolls the page.
- F19-15 Look of a shelf from the front (plan and picker): a frame with compartments. On a plan a compartment shows its name and all its boxes (name, or code), in the location picker up to three and then "+n". A row of compartments is as high as its fullest compartment; a row without boxes stays low. A box name wraps to two lines at word boundaries. The box icon is shown only in a shelf of up to three columns. Empty compartments are dimmed, the selected one is lime. Rooms from above keep plain blocks; shelves there do not show their compartments.

## Offline

Full. Plans are read from and written to the replica.

## Edge cases

- Two devices place two blocks on the same cells offline: both are kept and shown on top of each other. Edit mode marks them, and one of them is moved by hand.
- A place moved to another room is taken off the plan (F19-26).
- A location with more than 12 × 12 children cannot place them all. The rest stays in the chip list.

## GOOD

Someone who has never been in the cellar finds a box from the plan alone, also offline.

## DONE

- [x] Server rejects a block outside the grid
- [x] Place, drag, resize and remove a block on a phone viewport (e2e)
- [x] Room plan from above, shelf plan from the front
- [x] Block lists its boxes; box page opens the plan with its block selected
- [x] Works offline and syncs to a second device (e2e)
- [x] A new shelf with a size gets its compartments on its plan (room plan, e2e)
- [x] Setting the size of a shelf makes an even grid named in order; surplus boxes go to "Unsortiert" (unit + e2e)
- [x] A box is dragged between compartments on a phone viewport (e2e)
- [x] Shelf, cabinet, freezer and stack are dragged or tapped onto a room plan (e2e)
- [x] Arrow keys, Delete and Ctrl + Z work on the selected block (e2e)
- [x] Several blocks, or several boxes of a shelf, are picked with a frame or Shift + click and moved together (unit + e2e)
- [x] One places screen: buildings with their rooms, add by name only, guided first steps; room renamed, deleted and a block moved to another room on the plan (e2e)
- [x] A box is put into a compartment on the shelf map in the location picker (new box and edit box, e2e)
- [x] A room is set to 6 × 4 cells, is drawn in that proportion, refuses to shrink past a shelf, and a second device sees the size (e2e); server rejects a block outside the room and a room smaller than its blocks
