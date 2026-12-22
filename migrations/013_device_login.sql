-- ADR 0027: device-code CLI login. Device sessions are ordinary sessions with
-- kind 'device' and a fixed 24 h lifetime; their name is the client host name.
ALTER TABLE sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'web';
ALTER TABLE sessions ADD COLUMN name TEXT NOT NULL DEFAULT '';

-- Pending and approved device logins. The device code is stored hashed.
CREATE TABLE IF NOT EXISTS device_requests (
    device_key   TEXT PRIMARY KEY,
    user_code    TEXT NOT NULL UNIQUE,
    name         TEXT NOT NULL DEFAULT '',
    user_id      TEXT REFERENCES users(id) ON DELETE CASCADE,
    session_key  TEXT NOT NULL DEFAULT '',
    expires_at   TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    polled_at    TEXT NOT NULL DEFAULT ''
);
