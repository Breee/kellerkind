-- Compartments of a box (a freezer with several drawers). JSON array of names, '[]' = none.
ALTER TABLE boxes ADD COLUMN compartments TEXT NOT NULL DEFAULT '[]';
-- The compartment an item sits in: one of the box's names, '' = none.
ALTER TABLE items ADD COLUMN compartment TEXT NOT NULL DEFAULT '';
