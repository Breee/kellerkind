# F09 — QR codes

Phase: 3. Depends: F08. ADR [0005](../../adr/0005-qr-blank-and-per-box.md), [0015](../../adr/0015-memorable-codes.md). PoC: `02-qr-camera`. [data-model.md](../data-model.md) KK-DM-04.

## Summary

Every box has one current code: a word slug that is easy to remember (`IGEL-BIRNE-427`) or one the user typed (`WINTER-JACKEN`). QR payload is `{BASE_URL}/b/{code}`. Stock of unused codes for pre-printed stickers.

## Requirements

- F09-01 `POST /api/codes/batch` `{count:1–104}` with optional `locale` (`de`|`en`, picks the word list) creates unused codes (admin or member). There is no separate "request codes" screen: the print page (F16-04) calls it.
- F09-02 First scan of an unused or valid unknown code (F10) creates a box bound to that exact code.
- F09-03 Creating a box without a code takes one unused stock code, or generates one if stock is empty.
- F09-04 A code cannot move to another box. Replace label: new code, old `retired_at`; both open the box; UI on retired: "Altes Etikett, ersetzt".
- F09-05 Render QR in-app (high error correction) with lime on ink, quiet zone, code text under it.
- F09-06 A malformed or unrelated code: "Kein Kellerkind-Etikett". An HTTP(S) URL QR is accepted for the exact `/b/{code}` path regardless of host, so printed labels remain usable when an instance moves. Look-alike paths, query strings and arbitrary text are unrelated.
- F09-07 Print single label: box page → print (F16).
- F09-08 Code format: 3–32 characters, letters A–Z, digits, single hyphens, stored upper case, unique in the household. Generated codes are two nouns from the word list of the user's language plus a number 100–999. The box form has a "Code" field: empty takes a stock or generated code; typed text is normalised (upper case, ä→AE ö→OE ü→UE ß→SS, other characters → hyphen). A malformed or taken code is refused with a message. Changing the code of an existing box retires the old code (F09-04) and adds the new one; the old label still opens the box.

## Offline

Scanning a code already in the replica works. Unused stock and valid unknown codes can be assigned offline. If another device assigns the same code first, sync resolves the conflict as described below.

## Edge cases

- Two devices assign the same unused code offline: LWW on the code row; the losing box gets a new code on conflict toast.
- `BASE_URL` change: old stickers still have the old host, which is accepted because only the exact `/b/{code}` path identifies a Kellerkind label. No redirect service.

## GOOD

Print 24 blanks on Sunday, stick them in the cellar on Saturday, scan, name the box.

## DONE

- [x] Batch 24 unused
- [x] Assign on first scan
- [x] Per-box print preview contains `/b/{code}`
- [ ] Retired code still opens box
