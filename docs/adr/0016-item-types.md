# 0016 — Item type lives on the section; barcodes are remembered from the household's own items

Status: accepted (2026-11-30).

## Context

One add form for everything asked a jacket for a barcode and a tin for nothing useful. The user wants forms that fit what is stored (food, frozen food, clothes, things, supplies), a fast way to fill a box, and barcodes that are remembered because the same products are bought again.

## Decision

- Five fixed item types: `pantry`, `freezer`, `clothes`, `things`, `supplies`.
- The type is a field of the section (`sections.item_type`), not of the item. A box without a section stores its own answer in `boxes.item_type`.
- Items get plain optional columns (`size`, `person`, `season`, `kind`, `tag`, `frozen_on`, `opened`) instead of free custom fields.
- Remembered barcodes are read from the items already in the replica (newest item with that barcode and a real name, deleted ones included). No new entity and no new sync path.

## Options not taken

- Type per item: one more question for every item; a box almost always holds one kind of thing. Superseded by [0021](0021-item-type-per-item.md): each item has its own type, the box's type is the default.
- User-defined types and custom fields: flexible, but needs a form builder and makes guided flows impossible.
- A synced barcode table: exact, but a new entity for something the item rows already hold.

## Consequences

- A new type is a code change and a spec change.
- A product is forgotten only if every item with its barcode is purged from the replica; tombstones are kept, so this does not happen in practice.
- Freezer best-by suggestions are quality windows from freezer guides, not safety advice.
