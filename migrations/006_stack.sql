-- When a box got its place; orders the boxes of a stack (F19-19, ADR 0018).
ALTER TABLE boxes ADD COLUMN placed_at TEXT NOT NULL DEFAULT '';
-- What a piece of furniture is drawn as on the room plan: empty (shelf), cabinet or freezer (F19-20).
ALTER TABLE locations ADD COLUMN icon TEXT NOT NULL DEFAULT '';
