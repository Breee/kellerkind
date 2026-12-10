-- F23-04: the icon an item shows on its tile. '' = derive it from the name and
-- the item type, which is what every existing item keeps doing.
ALTER TABLE items ADD COLUMN icon TEXT NOT NULL DEFAULT '';
