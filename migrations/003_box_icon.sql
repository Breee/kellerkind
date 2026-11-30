-- Box icon (F08-09): a lucide icon name, empty means the default glyph.
ALTER TABLE boxes ADD COLUMN icon TEXT NOT NULL DEFAULT '';
