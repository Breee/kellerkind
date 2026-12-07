# F21 — Guided tour

Phase: 4. Depends: F01, F02 (boxes, QR), F08 (items). [ui.md](../ui.md) KK-UI-04.

## Requirements

- F21-01 On a user's first signed-in visit a "Tour" starts automatically. It is shown once per user (a flag on the user, stored in the replica meta so it works offline).
- F21-02 Step 1 is practical: boxes are created by scanning their QR code; the step names the print labels route (`/print`) for the codes. The step completes only when the user has created the box and scanned its code.
- F21-03 Later steps show the main screens in order: add an item, search, expiry dates, sections (Kategorien), printing labels, and settings. Each step has a short text and "Weiter" / "Zurück".
- F21-04 Every step can be skipped ("Überspringen"). Skipping or finishing sets the flag; the tour never starts again on its own.
- F21-05 "Tour starten" in "Konto & Sicherheit" replays the tour at any time.
- F21-06 The tour works offline and uses the same UI as the app (no separate pages).

## Edge cases

- A user who already has boxes still sees the tour once; step 1 is marked done when a box exists.
- The tour never blocks the app: a closed tour leaves every screen usable.

## GOOD

A new household is productive within minutes, without reading docs.

## DONE

- [ ] Auto-start on first visit, once per user
- [ ] Step 1 completes on box creation and QR scan
- [ ] Skip and finish set the flag; replay from Konto works
- [ ] Offline: tour runs from the replica

## PROOF plan

- `cd web && npx tsc --noEmit -p . && npx vitest run`
- `npx playwright test e2e/tour.spec.ts`
- `make https`, new user: tour starts; Konto replays it.
