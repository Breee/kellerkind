-- Plan block of a location on the plan of its parent (F19). plan_w 0 = not on the plan.
ALTER TABLE locations ADD COLUMN plan_x INTEGER NOT NULL DEFAULT 0;
ALTER TABLE locations ADD COLUMN plan_y INTEGER NOT NULL DEFAULT 0;
ALTER TABLE locations ADD COLUMN plan_w INTEGER NOT NULL DEFAULT 0;
ALTER TABLE locations ADD COLUMN plan_h INTEGER NOT NULL DEFAULT 0;
