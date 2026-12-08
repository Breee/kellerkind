# PoC 08 — fuzzy search

Question (#78, F15): can search find what people type (typos, plurals, umlauts, compounds, word order) with a ranked result, fast enough offline on a phone?

Run: `npm install && node poc.mjs` (Node 24, MiniSearch 7.2.0, MIT). Output in `run.log`.

Compared:
- **own**: q-gram index over the distinct vocabulary (q=2), German fold on both sides (ö→o, ü→u, ä→a, oe/ue/ae→o/u/a, ß→ss), per-word match by exact, prefix, compound substring, or restricted Damerau distance within an allowance (≤3 letters 0, ≤6 letters 1, else 2).
- **minisearch**: `fuzzy: 0.2, prefix: true` on normalised text.

Result (`run.log`):

```
top-3 hits: own 15/16, minisearch 14/16
5000 items: own build 16 ms, minisearch build 32 ms
query avg ms: own 0.154, minisearch 0.513
```

Misses:
- `Haferdrink` → `Hafermilch` (both): a synonym, not a spelling error. Needs a household synonym list, a separate feature.
- `Oel` → `Öl` for minisearch only: its fold does not map `oe`.

Findings for the build:
- Index the vocabulary, not the items. The q-gram postings point to words; items hang off words. This keeps the index small.
- Compound and typing-in-progress matches need a substring/prefix rule, otherwise "Stirn Lampe" and "Ei" fail. A first version without that rule scored 11/16.
- The German fold must run on query and document. Folding only the document missed "Oel".
- Not tested on a real phone. Timing is Node on the dev machine.
