# F16 — Print labels

Phase: 4. Depends: F09.

## Requirements

- F16-01 `/print` first asks what to print: **blank labels** (new codes for boxes that do not exist yet) or **labels for boxes** (pick boxes, all or some). The choice is always visible.
- F16-02 Box page: print one large label (QR ≥ 40 mm).
- F16-03 Browser print CSS (`@media print`). No extra PDF library unless PoC shows print CSS fails on iOS Safari / Firefox — then ADR.
- F16-04 Blank labels: amount 1–104, default one full page. Option "use unused codes first". Missing codes are created (same as batch, F09-01) only when Print is pressed; the preview shows placeholders for them.
- F16-05 Preview before `window.print()`. The preview is the real page in mm, zoomed to fit.
- F16-06 Label size is fixed per choice and never changes with the number per row: S (QR 20 mm, label 28×36), M (QR 30 mm, 38×46), L (QR 45 mm, 53×61). Per row: 1 up to what fits the paper. Paper: A4, A5, Letter. Margin 8 mm. Rows per page and page count follow.
- F16-07 Each label: QR, code, and below it the box name (box labels) or "Neue Box" (blank). Text never leaves its label; long names are cut with an ellipsis.
- F16-08 Only the pages print: no navigation, rail, banners or toasts, no empty trailing page, at phone and desktop width.

## Offline

Preview from replica codes works. Creating extra stock codes works offline (F09).

## Edge cases

- Print CSS must keep QR scannable (no background graphics over the quiet zone). If iOS Safari still scales them down, that is a PoC fail → ADR for PDF.
- Printing the same stock sheet twice is allowed; they are the same codes.

## GOOD

One A4 sheet, kitchen printer, stickers in the drawer before the cellar trip.

## DONE

- [x] Print preview contains distinct `/b/{code}` strings, one per label
- [x] Label and QR size in mm are equal for 1 and the maximum per row
- [x] No text leaves its label
- [x] Single label contains the box's current code
