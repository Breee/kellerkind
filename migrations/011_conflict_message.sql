-- Preserve the actionable rejection text when a client retries a mutation.
ALTER TABLE mutations ADD COLUMN message TEXT NOT NULL DEFAULT '';
