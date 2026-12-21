# F24 — Guided barcode review and Cellar-Shopping

Phase: 4. Depends: F10, F14, F20, F22. Issue: #92. Related: [F20](F20-item-types.md), [sync](../sync.md).

## Requirements

- F24-01 A box has two prominent actions: **Add item** and **Take item**. A scanned box QR still opens the box. No product scan silently affects another box.
- F24-02 Both barcode flows use the shared guided review ([F20-14](F20-item-types.md)): barcode, editable household name, upstream name/link or a precise failure state, and all household occurrences with box/location/quantity. Naming an unresolved occurrence works offline via normal item mutations; it never overwrites user-entered names or discards queued edits.
- F24-03 **Take item** opens the barcode scanner. A unique live match in the current box opens **Take 1? Yes / No**. Multiple live rows sharing a barcode require choosing a row before that same confirmation. The displayed household occurrences may link to other boxes for orientation, but only rows in this box can be decremented here.
- F24-04 **No** changes nothing. **Yes** subtracts `quantityStep(item.unit)` once, clamped at zero; zero-quantity rows remain present. A no-match or already-empty scan changes nothing and explains why. No-match offers an in-place manual-code retry and search-by-name. Camera/image/manual-code decoding cannot double-apply one confirmation.
- F24-05 After either decision ask **Take another one? Yes / No**. Yes returns to scanning; No returns to the box. After a decrement, show the remaining quantity and **Undo** before this choice. Undo restores the exact previous quantity through a normal mutation. If a later local edit or deletion changed the selected row, do not overwrite it; report that it changed and offer the next scan. Immediate Undo is sheet-local: reload or closing the sheet discards only that undo offer, never the saved decrement or other queued edits.
- F24-06 Matching, naming, decrement and Undo work fully offline without OpenFoodFacts. Online lookup only enriches the review; a late lookup never overwrites a typed name. Errors are shown in the sheet, with no silent write. Existing add/edit/delete/photo behavior and the PWA update prompt remain unchanged.
- F24-07 #91's Barcodes directory and #90's OpenFoodFacts contribution are separate; neither is needed for shopping.

## GOOD

One box scan, Take item, then a calm one-handed flow per product: identify it, see where/how many exist, explicitly confirm Yes or No, and choose whether to scan another. Unclear upstream names never block removal. Duplicate expiry rows are not silently merged, and no inventory is lost on cancellation, reload or reconnect.

## DONE / PROOF

Focused model/unit tests plus real built-app Playwright cover successful lookup/link, missing database name with immediate correction, unavailable/offline lookup, household locations/quantities including zero, unique/duplicate/no match, No, Yes, repeated units, exact Undo, stale selected quantity, offline reload/reconnect and navigation. Then full Go test/vet, full Vitest/build, affected and full sequential Playwright, Compose smoke, Helm checks and independent review. Release/deploy only with explicit authorization; no production records or lookup caches are modified.