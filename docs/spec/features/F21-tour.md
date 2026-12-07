# F21 — Guided tour

Phase: 4. Depends: F01, F02 (boxes, QR), F08 (items). [ui.md](../ui.md) KK-UI-04.

## Requirements

- F21-01 On a user's first signed-in visit a "Tour" starts automatically. It is shown once per user (a flag on the user, stored in the replica meta so it works offline).
- F21-02 Each step highlights the exact control to use (a ring around it, anchored by `data-tour`) and the card sits away from it. Steps that ask for an action advance on their own when the user did it; info steps use "Weiter".
- F21-03 Steps, in order:
  1. `nav-boxes` — highlight "Boxen" in the navigation; advances when the boxes screen opens.
  2. `box-new` — highlight "Neue Box"; advances when a box page opens (box saved).
  3. `item-add` — highlight "Artikel hinzufügen" on the box; advances when the box holds an item.
  4. `box-print` — highlight the box label's "Drucken": every box has a QR label. "Weiter".
  5. `nav-search` — highlight "Suche"; advances when the search screen opens.
  6. `search-input` — highlight the search field: items are found by name. "Weiter".
  7. `nav-print` — highlight "Etiketten drucken" (rail on desktop; on mobile first "Mehr", then the entry); advances when `/print` opens.
  8. `print-controls` — explain printing many QR labels at once. "Fertig".
  "Zurück" returns to the previous step.
- F21-04 Every step can be skipped ("Überspringen"). Skipping or finishing sets the flag; the tour never starts again on its own.
- F21-05 "Tour starten" in "Konto & Sicherheit" replays the tour at any time.
- F21-06 The tour works offline and uses the same UI as the app (no separate pages).

## Edge cases

- A user who already has boxes still sees the tour once; opening an existing box also completes step 2.
- If a highlighted control is not on screen (hidden or inside a closed sheet), only the card shows.
- The tour never blocks the app: a closed tour leaves every screen usable.

## GOOD

A new household is productive within minutes, without reading docs.

## DONE

- [ ] Auto-start on first visit, once per user
- [ ] Each step highlights its control; action steps advance on the action
- [ ] Skip and finish set the flag; replay from Konto works
- [ ] Offline: tour runs from the replica

## PROOF plan

- `cd web && npx tsc --noEmit -p . && npx vitest run`
- `npx playwright test e2e/tour.spec.ts`
- `make https`, new user: tour starts; Konto replays it.
