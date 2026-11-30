# PoC 07 — plan grid

Question (F19, #31): can blocks on a 12 × 12 grid be moved and resized by touch with plain DOM, pointer events and no library?

Run: `./run.sh` (uses Playwright 1.x from `web/node_modules`, Chromium, Pixel 7 touch emulation, real touch events through CDP `Input.dispatchTouchEvent`).

Result (2026-11-30, `run.log`, picture `result.png`):

```
touch drag snaps to cells: ok
corner resize snaps to cells: ok
overlap refused: ok
grid edge clamps: ok
state survives reload: ok
POC 07: ALL CHECKS PASSED
```

Findings for the build:

- `touch-action: none` on the grid and the blocks plus `setPointerCapture` is enough; the page does not scroll while a block is dragged.
- A move past the edge must be clamped to the grid, not refused. A refused move left the block one cell short, because the finger jumps more than one cell between two events.
- A move onto another block is refused; the block stays at the last free place.
- Not tested on a real phone.
