# 0015 — Codes are word slugs or chosen by the user

Status: accepted (2026-11-30). Changes the code format of [0005](0005-qr-blank-and-per-box.md).

## Context

Codes were 10 random Crockford characters (`7K3M9QX2AB`). Nobody can remember or say them, and typing one by hand is error-prone. The user asked for codes "die man sich gut merken kann oder selbst definiert".

## Decision

- Format: 3–32 characters, `^[A-Z0-9]+(-[A-Z0-9]+)*$`, stored upper case, compared case-insensitive, unique in the household.
- Generated codes: `WORD-WORD-NNN`, two nouns from a built-in German or English list (by the user's language) and a number 100–999. The same lists live in Go (`internal/inventory/words.go`) and in the client (`web/src/replica/words.ts`) so codes can be made offline.
- The user may type an own code in the box form. Input is normalised (upper case, umlauts spelled out, other characters become hyphens).
- A code still never moves to another box. Changing a box's code retires the old row and adds a new one.
- Existing 10-character codes match the new format and stay valid. No migration.

## Consequences

- About 190 × 190 × 900 ≈ 32 million generated combinations per language. Collisions are rare for a household (≤ 10k boxes) and are caught by the unique rule: the server retries, an offline client gets a conflict on push.
- Codes are guessable. That is accepted: a code only names a box, and reading a box needs a signed-in session.
- Longer codes need more room on a label: the print label wraps the code text.
- Two devices may pick the same own code while offline. The second push is refused as a conflict and the user must choose another code.
