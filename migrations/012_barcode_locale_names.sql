-- Keep both product translations without a second upstream request. Existing
-- generic cached names remain usable until their normal expiry.
ALTER TABLE barcode_cache ADD COLUMN product_name_de TEXT NOT NULL DEFAULT '';
ALTER TABLE barcode_cache ADD COLUMN product_name_en TEXT NOT NULL DEFAULT '';
