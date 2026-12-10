# F15 — Search

Phase: 4. Depends: F08, F11, F07.

## Requirements

- F15-01 `/search` large field, searches replica: item name, box name, code, notes, barcode, product_name.
- F15-02 Results grouped Items / Boxes. Item line: name → box → location path.
- F15-03 Case-insensitive, substring, diacritics-insensitive for German (`öl` matches `Öl`). German fold on query and text: ß→ss, oe/ue/ae match ö/ü/ä, so `Oel` matches `Öl` and `Spuelmittel` matches `Spülmittel`.
- F15-06 Fuzzy: each query word matches a word of the item or box text by exact, prefix, compound part (3+ letters), or a typo within an allowance (≤3 letters 0, ≤6 letters 1, longer 2). Plurals and word stems match as prefixes (`Ei` finds `Eier`). Every query word must match. Order: exact substring hits first, then fuzzy hits by total score (lower first). Fuzzy hits never hide exact hits.
- F15-04 Empty query: recents (last 10 opened boxes/items) or a prompt to type. Deleted boxes are not listed. In recents and in results: a box without a name shows its code as the name, and a row without a box name or place has no second line (no placeholder dash).
- F15-05 Works fully offline.
- F15-07 Approximate hits stand under the exact ones and carry the mark "Ähnlich". An exact hit is never pushed below an approximate one.
- F15-08 Empty result: say that nothing was found and offer "Neu anlegen" with the typed text as the name of the new box.

## Known limits

- Synonyms ("Haferdrink" for "Hafermilch") are not matched. Needs a separate synonym feature.

## Offline

Full. Search never hits the network.

## Edge cases

- Tombstones are not in results.
- Query of only spaces = empty query (recents).
- Codes match case-insensitive.

## GOOD

"Where is the camping stove?" → box + Dachboden / Kiste 3, under a second.

## DONE

- [x] Offline search hits
- [x] Öl/öl fixture
- [x] Fuzzy: typos, plurals, umlaut-free spelling and word order (unit tests `src/lib/fuzzy.test.ts`, `src/lib/search.test.ts`)
- [x] Ranking: exact before approximate, lower score first
- [x] 5 000 items answered in under 50 ms (`src/lib/fuzzy.perf.test.ts`)
- [x] Playwright: typo search finds the item offline (`e2e/search.spec.ts`)
