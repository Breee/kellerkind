ALTER TABLE sections ADD COLUMN item_type TEXT NOT NULL DEFAULT 'things';
ALTER TABLE boxes ADD COLUMN item_type TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN size TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN person TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN season TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN frozen_on TEXT;
ALTER TABLE items ADD COLUMN kind TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN opened INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN tag TEXT NOT NULL DEFAULT '';

-- Seeded sections get their type; the new server_seq makes replicas pull them.
UPDATE server_seq SET value = value + 1 WHERE id = 1;
UPDATE sections SET item_type = 'pantry', server_seq = (SELECT value FROM server_seq WHERE id = 1)
  WHERE slug IN ('essen', 'food');
UPDATE sections SET item_type = 'clothes', server_seq = (SELECT value FROM server_seq WHERE id = 1)
  WHERE slug IN ('kleidung', 'clothes');
