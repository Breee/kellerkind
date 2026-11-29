# F16 — Print labels

Phase: 4. Depends: F09.

## Requirements

- F16-01 `/print`: stock sheet. Choose 24 (3×8) or 40 (5×8) on A4. Each cell: QR, code, wordmark.
- F16-02 Box page: print one large label (QR ≥ 40 mm).
- F16-03 Browser print CSS (`@media print`). No extra PDF library unless PoC shows print CSS fails on iOS Safari / Firefox — then ADR.
- F16-04 Sheet uses unused stock; if not enough, create more (same as batch) then print.
- F16-05 Preview before `window.print()`.

## Offline

Preview from replica codes works. Creating extra stock codes works offline (F09).

## Edge cases

- Print CSS must keep QR scannable (no background graphics over the quiet zone). If iOS Safari still scales them down, that is a PoC fail → ADR for PDF.
- Printing the same stock sheet twice is allowed; they are the same codes.

## GOOD

One A4 sheet, kitchen printer, stickers in the drawer before the cellar trip.

## DONE

- [ ] Print preview contains 24 distinct `/b/{code}` strings
- [ ] Single label contains the box's current code
