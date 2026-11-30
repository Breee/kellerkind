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
