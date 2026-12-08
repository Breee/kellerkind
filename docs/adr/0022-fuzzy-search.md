# 0022 — Fuzzy search: own q-gram vocabulary index, no library

Status: accepted (2026-12-08). Changes F15-03 and adds F15-06 of [F15](../spec/features/F15-search.md). Evidence: [PoC 08](../../pocs/08-fuzzy-search/README.md), #78.

## Context

F15 searched by substring only. Users mistype, use plurals, split or reorder compound names, and type without umlauts. The search runs offline in the browser over the replica, so the index must be built and queried on the phone without network.

## Options considered

- **MiniSearch 7.2.0** (MIT): fuzzy and prefix built in. PoC: 14 of 16 cases, misses `Oel` → `Öl` because it does not fold `oe`. Build 32–38 ms, query 0.4–0.5 ms for 5 000 items.
- **Own q-gram vocabulary index** with restricted Damerau distance and a German fold: 15 of 16 cases (the one miss is a synonym, not a spelling error). Build 16 ms, query 0.1–0.15 ms.
- FlexSearch and Fuse.js: not run in the PoC. Fuse.js scans every item per query, which is slower at 5 000 items.

## Decision

Own index in `web/src/lib/fuzzy.ts`, built from the replica in memory on each search call. It indexes the vocabulary (distinct words), not the items. Matching per query word: exact, prefix, compound substring (3+ letters), or a typo within an allowance (≤3 letters 0, ≤6 letters 1, else 2). The German fold (ß→ss, oe/ue/ae) applies to query and documents.

Reason: smaller and faster than MiniSearch on the German fixture, and the matching rules (compound, fold, allowance) are small enough to test directly. No new dependency.

## Consequences

- Synonyms ("Haferdrink" → "Hafermilch") are not matched. A household synonym list would be a separate feature and needs its own spec change.
- The index is rebuilt on each search. Acceptable at the expected size (a few thousand items); revisit if the PoC timing changes on a phone.
- Not tested on a real phone yet (#78 DONE).
