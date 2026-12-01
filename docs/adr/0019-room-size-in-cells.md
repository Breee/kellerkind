# 0019 — A room has its own size in cells

Status: accepted (2026-12-01). Supersedes the fixed grid size of [0017](0017-plan-is-a-grid-of-blocks.md) for rooms.

## Context

ADR 0017 gave every plan a 12 × 12 grid. A square of 144 cells is too big for a small cellar and has the wrong shape for a long one, so shelves look lost and the proportions say nothing. The owner wants to set length and depth, in cells.

## Decision

A room stores `grid_w` and `grid_h` (1–24 each; 0 = not set = 12 × 12). The plan is drawn with square cells in that proportion. Blocks of the children must lie inside the grid of the room; the server checks this, and refuses a room size that would leave a child block outside. Furniture keeps the 12 × 12 grid, because its compartments are an even division of it (F19-12).

## Options not taken

- Centimetres: more to type, and nothing in the app needs real lengths.
- Scaling the blocks when the room size changes: positions would move without the user doing it.
- Cutting off blocks that fall outside: silent loss of work; refusing is clearer.

## Consequences

- Existing rooms stay 12 × 12 until changed.
- Two devices can, offline, shrink a room and move a shelf outside the new size; the later of the two is rejected by the server as invalid and shown as a failed change.
