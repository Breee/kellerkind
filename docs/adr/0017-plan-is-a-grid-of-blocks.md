# 0017 — The plan is a grid of blocks stored on the location

Status: accepted (2026-11-30).

## Context

The user wants a plan of the cellar, from above and from the front, to find a box without knowing the room (#31). The user decided: "grid with blocks is enough (lime style too)".

## Decision

- A plan is a 12 × 12 grid. Each child location is a block with a cell position and a size.
- The block is stored on the location row (`plan_x`, `plan_y`, `plan_w`, `plan_h`). Width 0 means "not on the plan". No new entity.
- The plan of a site or a room is the view from above. The plan of a piece of furniture is the view from the front. The view is derived from `kind`, not stored.
- The editor is plain DOM with pointer events and CSS grid. No drawing library.
- The server checks that a block is inside the grid. Overlap is prevented in the editor only.

## Options not taken

- Free canvas (SVG or a canvas library, walls, rotation, scale in metres): closer to a real floor plan, but far more editor work on a phone, and the user said a grid is enough.
- A separate `plan` entity with shapes linked to locations: allows shapes without a location and several plans per room, but adds a sync entity and a second place where a shelf is named.
- A grid size chosen per plan: fits long rooms better, but adds a setting and a resize rule for blocks that fall outside.
- Server-side overlap check: two offline devices would get conflicts for a problem that is easy to see and fix on the plan.

## Consequences

- A thing can be on the plan only if it is a location. A door or a window cannot be drawn.
- Sizes are rough. The plan shows order and neighbourhood, not metres.
- Last write wins per location, so a block moved on two devices ends up where the later edit put it.

## Later

- The compartments of a shelf are not edited as free blocks. A shelf is an even grid set by its size (F19-12, F19-13); the blocks are still stored the same way.
