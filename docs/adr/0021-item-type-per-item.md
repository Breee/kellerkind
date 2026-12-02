# 0021 — Each item has its own item type; the box's type is the default

Status: accepted (2026-12-02). Changes F20-02, F20-11 of [F20](../spec/features/F20-item-types.md). Builds on [0016](0016-item-types.md).

## Context

The item type came from the box (its section, or the box's own answer). A box with a jar of jam and a pair of socks needed two boxes, or one of the items got the wrong form (#65).

## Decision

- Items store `item_type` (new column, empty for old items). The server validates it like the box's type.
- The box's type stays as the default: the add sheet opens on it and shows the five types as chips; a chip switches the form for the next item.
- Editing shows the fields of the item's type and the same chips, so the type can be changed later. Switching keeps name, count, notes and photo. An item without its own type follows the box's type.

## Options not taken

- Drop the type of box and section: every add would start with a choice, and one-type boxes (the freezer) would lose a tap for nothing.
- Derive the type from the filled fields: guesses, and an item with only a name has no answer.

## Consequences

- One tap to add an item of another type; boxes with one type work as before.
- Old items follow the box's type until they are edited and saved; nothing is migrated.
