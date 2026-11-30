# F09 — QR codes

Phase: 3. Depends: F08. ADR [0005](../../adr/0005-qr-blank-and-per-box.md). PoC: `02-qr-camera`. [data-model.md](../data-model.md) KK-DM-04.

## Summary

Every box has one current 10-char Crockford code. QR payload is `{BASE_URL}/b/{code}`. Stock of unused codes for pre-printed stickers.

## Requirements

- F09-01 `POST /api/codes/batch` `{count:1–104}` creates unused codes (admin or member). There is no separate "request codes" screen: the print page (F16-04) calls it.
- F09-02 First scan of unused code (F10) creates a box bound to it.
- F09-03 Creating a box without a code takes one unused stock code, or generates one if stock is empty.
- F09-04 A code cannot move to another box. Replace label: new code, old `retired_at`; both open the box; UI on retired: "Altes Etikett, ersetzt".
- F09-05 Render QR in-app (high error correction) with lime on ink, quiet zone, code text under it.
- F09-06 Unknown code online: "Kein Kellerkind-Etikett".
- F09-07 Print single label: box page → print (F16).

## Offline

Scanning a code already in the replica works. Unused stock on this device can be assigned. A code that only exists on the server is unknown until pull.

## Edge cases

- Two devices assign the same unused code offline: LWW on the code row; the losing box gets a new code on conflict toast.
- `BASE_URL` change: old stickers still have old host. v1: do not change `BASE_URL` after print; document. No redirect service.

## GOOD

Print 24 blanks on Sunday, stick them in the cellar on Saturday, scan, name the box.

## DONE

- [x] Batch 24 unused
- [x] Assign on first scan
- [x] Per-box print preview contains `/b/{code}`
- [ ] Retired code still opens box
