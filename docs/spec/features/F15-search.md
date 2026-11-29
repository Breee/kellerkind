# F15 — Search

Phase: 4. Depends: F08, F11, F07.

## Requirements

- F15-01 `/search` large field, searches replica: item name, box name, code, notes, barcode, product_name.
- F15-02 Results grouped Items / Boxes. Item line: name → box → location path.
- F15-03 Case-insensitive, substring, diacritics-insensitive for German (`öl` matches `Öl`).
- F15-04 Empty query: recents (last 10 opened boxes/items) or a prompt to type.
- F15-05 Works fully offline.

## GOOD

"Where is the camping stove?" → box + Dachboden / Kiste 3, under a second.

## DONE

- [ ] Offline search hits
- [ ] Öl/öl fixture
