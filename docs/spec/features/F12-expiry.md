# F12 — Expiry dates

Phase: 4. Depends: F11. ADR [0009](../../adr/0009-rich-items.md).

## Requirements

- F12-01 Optional `expiry` date on item (no time).
- F12-02 Box list: warning dot if expiry ≤7 days, danger if < today (local timezone of the device).
- F12-03 `/expiry`: groups Expired, Soon (7 days), sorted by date. Tap → box.
- F12-04 More nav has Expiry when at least one dated item exists; always reachable from More.
- F12-05 No notifications in v1.

## Offline

Full (dates are on the replica).

## GOOD

You see the yogurt that dies tomorrow without opening every box.

## DONE

- [ ] Fixtures: expired, soon, later — groups correct
- [ ] Timezone: date-only, no UTC shift of the calendar day
