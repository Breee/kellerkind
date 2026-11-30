# 0018 — A stack orders its boxes by when they were placed

Status: accepted (2026-11-30)

## Context

Some households have no shelf and put boxes on top of each other. The owner's rule: "we assume they just put the box on top"; the stack expands by itself.

## Decision

- New location kind `stack`. It cannot be a parent and has no plan of its own.
- Boxes get `placed_at` (UTC timestamp, empty for old rows). The device sets it whenever `location_id` of a box changes, also offline.
- A stack shows its boxes ordered by `placed_at`, newest on top; ties and empty values fall back to the box id.

## Options not taken

- A position number per box that people sort by hand: more work for the person than the pile is worth.
- Ordering by `updated_at`: renaming a box would move it to the top.

## Consequences

- No drag to reorder. To correct the order, put the box into the stack again.
- Two devices that place boxes offline are ordered by their clocks.
