# F19 — Plan

Phase: 5. [data-model.md](../data-model.md) KK-DM-03. ADR [0017](../../adr/0017-plan-is-a-grid-of-blocks.md). PoC `pocs/07-plan-grid/`.

A plan shows where things stand. It is a grid, and the things are blocks on it. There is no free drawing.

## Requirements

- F19-01 Every site, room and piece of furniture has one plan. The plan shows its direct children as blocks; without children it is empty and children can be added on it.
- F19-02 The view follows the kind of the location: a site or a room is seen from above ("from above"), a piece of furniture is seen from the front ("from the front"). A position has no plan.
- F19-03 The grid has 12 columns and 12 rows. A block has a column, a row, a width and a height in whole cells, and at least 1 × 1. A block stays inside the grid.
- F19-04 A block shows the name of the location and the number of live boxes in it, including the boxes of the locations below it.
- F19-05 `/plan` lists the locations that have a plan, as a tree. `/plan/$id` shows one plan. "More" links to `/plan`.
- F19-06 Tap a block: it is selected, and the boxes in it are listed under the grid as links. If the block has a plan of its own, a link opens that plan (room → shelf).
- F19-07 Edit mode (a button on the plan):
  - Children that are not on the plan are listed as chips. Tap a chip, then tap a free cell: the block is placed there, 2 × 2, or smaller if there is not enough room.
  - Drag a block to move it. Drag its corner handle to change its size. Both snap to cells.
  - The selected block can also be moved and resized with buttons, and taken off the plan.
  - A new child location can be added with a name. It gets the next kind (site → room → furniture → position).
  - Blocks do not overlap. A move or a size that would overlap or leave the grid is not applied.
- F19-08 The box page shows "Show on plan" if the location of the box, or one above it, is on a plan. It opens the plan of the parent with that block selected.
- F19-09 Blocks use the app style: the selected block is lime, other blocks are dark cards with a lime border when they hold boxes.
- F19-10 Writes go through mutations (entity `location`). Deleting a location takes its block away.
- F19-11 All texts in German and English.
- F19-16 On a room plan a shelf opens from the front in a sheet on top of the room ("Von vorn ansehen" on the selected block, in view mode and in edit mode). The sheet is the shelf's plan with everything it can do; opened from edit mode it starts in edit mode. The shelf also keeps its own page (`/plan/$id`), which the box page links to.
- F19-17 A shelf with 1 to 12 compartments, none of which is on its plan, shows them stacked from top to bottom in their order, each as wide as the shelf. This holds on the shelf plan, in the location picker and for "Show on plan". Starting to edit such a shelf stores that layout. As soon as one compartment has a block, the others without one are chips; more than 12 stay chips.
- F19-18 Under its place the box page, and the box form under the chosen place, show two minimaps side by side: the room from above with only the outlines of its blocks and the shelf (or other block) of the box filled lime, and that shelf from the front with only its compartments and the compartment of the box filled lime. They show no boxes and no names inside; the caption under each names room and shelf, and the compartment. They are not links: "Show on plan" is the detail view. A minimap is left out when there is no block for it.
- F19-12 A new shelf (kind furniture) asks for its size: compartments side by side and on top of each other, 1–12 each, or none (default), with a small preview. Saving creates the compartments as positions named "Fach 1", "Fach 2" … ("Compartment N" in English), numbered left to right, top to bottom, and lays them out on the shelf's plan so that they fill it (cell edges at round(i · 12 / n)). The question is asked in the location editor and when a shelf is added on a room plan; it is not asked where a shelf could have no children (lowest level).
- F19-13 The plan of an existing shelf has "Fächer anlegen" in edit mode (size as in F19-12, default 2 × 3). Afterwards the shelf is exactly that grid: the compartments it already has keep their boxes and move into the first cells (left to right, top to bottom, in the order they have on the plan, those not on the plan after them); the remaining cells get new compartments named with the lowest "Fach N" not in use. If there are more compartments than cells, the surplus is taken off the plan and shown as chips. The text under the size says how many are arranged and how many are new.
- F19-14 Location picker (F07-04): tapping a shelf that has compartments on its plan shows the shelf from the front inside the sheet. Tapping a compartment chooses it; "Ganzes Regal" chooses the shelf itself; children that are not on the plan are offered as chips; "Alle Orte" goes back to the list. The sheet opens on the shelf the box is in, with its compartment marked.
- F19-15 Look of a shelf from the front (plan and picker): a frame with compartments. A compartment shows its name and up to three of its boxes (icon and name, or code), then "+n". Empty compartments are dimmed, the selected one is lime. Rooms from above keep plain blocks; shelves there do not show their compartments.

## Offline

Full. Plans are read from and written to the replica.

## Edge cases

- Two devices place two blocks on the same cells offline: both are kept and shown on top of each other. Edit mode marks them, and one of them is moved by hand.
- A child moved to another parent in the location editor is taken off the plan.
- A location with more than 12 × 12 children cannot place them all. The rest stays in the chip list.

## GOOD

Someone who has never been in the cellar finds a box from the plan alone, also offline.

## DONE

- [x] Server rejects a block outside the grid
- [x] Place, drag, resize and remove a block on a phone viewport (e2e)
- [x] Room plan from above, shelf plan from the front
- [x] Block lists its boxes; box page opens the plan with its block selected
- [x] Works offline and syncs to a second device (e2e)
- [x] A new shelf with a size gets its compartments on its plan (location editor and room plan, e2e)
- [x] "Fächer anlegen" adds only missing compartments (unit + e2e)
- [x] A box is put into a compartment on the shelf map in the location picker (new box and edit box, e2e)
