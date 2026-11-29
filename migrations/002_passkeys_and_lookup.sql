-- Passkeys: a stable opaque handle per user, queryable credential ids and
-- per-credential RP id / last-use tracking. Existing users get a random handle.
ALTER TABLE users ADD COLUMN user_handle TEXT NOT NULL DEFAULT '';
UPDATE users SET user_handle = lower(hex(randomblob(24))) WHERE user_handle = '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_user_handle ON users(user_handle) WHERE user_handle != '';

ALTER TABLE webauthn_credentials ADD COLUMN credential_id BLOB NOT NULL DEFAULT x'';
ALTER TABLE webauthn_credentials ADD COLUMN rpid TEXT NOT NULL DEFAULT '';
ALTER TABLE webauthn_credentials ADD COLUMN user_handle TEXT NOT NULL DEFAULT '';
ALTER TABLE webauthn_credentials ADD COLUMN last_used_at TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_webauthn_credential_id ON webauthn_credentials(credential_id);

-- Barcode cache (the earlier placeholder schema is disposable). Entries are
-- either found, not_found (negative cache) or error (retry throttle).
DROP TABLE IF EXISTS barcode_cache;
CREATE TABLE barcode_cache (
    code        TEXT PRIMARY KEY,
    status      TEXT NOT NULL,
    product_name TEXT NOT NULL DEFAULT '',
    brand       TEXT NOT NULL DEFAULT '',
    quantity    TEXT NOT NULL DEFAULT '',
    expires_at  TEXT,
    next_try_at TEXT
);
