-- Server-only tables and the syncable inventory replica.
CREATE TABLE IF NOT EXISTS instance (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    household_name  TEXT NOT NULL DEFAULT 'Kellerkind',
    default_locale  TEXT NOT NULL DEFAULT 'de',
    sync_cut        INTEGER NOT NULL DEFAULT 0,
    sections_seeded INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO instance (id) VALUES (1);

CREATE TABLE IF NOT EXISTS server_seq (
    id    INTEGER PRIMARY KEY CHECK (id = 1),
    value INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO server_seq (id) VALUES (1);

CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    username      TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name  TEXT NOT NULL DEFAULT '',
    role          TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    password_hash TEXT,
    active        INTEGER NOT NULL DEFAULT 1,
    locale        TEXT NOT NULL DEFAULT 'de',
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_agent    TEXT NOT NULL DEFAULT '',
    expires_at    TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    last_seen_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS setup_tokens (
    token_hash   TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at   TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    consumed_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_setup_tokens_user ON setup_tokens(user_id);

CREATE TABLE IF NOT EXISTS totp (
    user_id      TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    secret_enc   TEXT NOT NULL,
    confirmed_at TEXT NOT NULL DEFAULT '',
    last_step    INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recovery_codes (
    code_hash TEXT PRIMARY KEY,
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_recovery_codes_user ON recovery_codes(user_id);

-- Schema only: WebAuthn credentials are added after PoC 05.
CREATE TABLE IF NOT EXISTS webauthn_credentials (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT NOT NULL DEFAULT '',
    credential TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webauthn_credentials_user ON webauthn_credentials(user_id);

CREATE TABLE IF NOT EXISTS login_attempts (
    key          TEXT PRIMARY KEY,
    failures     INTEGER NOT NULL,
    locked_until INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS rate_limits (
    scope    TEXT NOT NULL,
    key      TEXT NOT NULL,
    count    INTEGER NOT NULL,
    reset_at INTEGER NOT NULL,
    PRIMARY KEY (scope, key)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits(reset_at);

-- Syncable entities. server_seq is assigned by the server on each applied write.
CREATE TABLE IF NOT EXISTS sections (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    slug        TEXT NOT NULL,
    icon        TEXT NOT NULL DEFAULT 'package',
    color       TEXT NOT NULL DEFAULT '#64748b',
    sort        INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT,
    updated_at  TEXT NOT NULL,
    updated_by  TEXT NOT NULL,
    server_seq  INTEGER NOT NULL DEFAULT 0,
    deleted_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_sections_seq ON sections(server_seq);

CREATE TABLE IF NOT EXISTS locations (
    id          TEXT PRIMARY KEY,
    parent_id   TEXT,
    name        TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'room',
    sort        INTEGER NOT NULL DEFAULT 0,
    updated_at  TEXT NOT NULL,
    updated_by  TEXT NOT NULL,
    server_seq  INTEGER NOT NULL DEFAULT 0,
    deleted_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_locations_seq ON locations(server_seq);
CREATE INDEX IF NOT EXISTS idx_locations_parent ON locations(parent_id);

CREATE TABLE IF NOT EXISTS codes (
    id          TEXT PRIMARY KEY,
    code        TEXT NOT NULL UNIQUE,
    box_id      TEXT,
    batch_id    TEXT,
    retired_at  TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    updated_by  TEXT NOT NULL,
    server_seq  INTEGER NOT NULL DEFAULT 0,
    deleted_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_codes_box ON codes(box_id);
CREATE INDEX IF NOT EXISTS idx_codes_seq ON codes(server_seq);

CREATE TABLE IF NOT EXISTS boxes (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL DEFAULT '',
    section_id  TEXT,
    location_id TEXT,
    notes       TEXT NOT NULL DEFAULT '',
    photo_id    TEXT,
    updated_at  TEXT NOT NULL,
    updated_by  TEXT NOT NULL,
    server_seq  INTEGER NOT NULL DEFAULT 0,
    deleted_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_boxes_seq ON boxes(server_seq);
CREATE INDEX IF NOT EXISTS idx_boxes_section ON boxes(section_id);
CREATE INDEX IF NOT EXISTS idx_boxes_location ON boxes(location_id);

CREATE TABLE IF NOT EXISTS items (
    id           TEXT PRIMARY KEY,
    box_id       TEXT NOT NULL,
    name         TEXT NOT NULL,
    quantity     REAL NOT NULL DEFAULT 1,
    unit         TEXT NOT NULL DEFAULT 'pcs',
    expiry       TEXT,
    barcode      TEXT,
    product_name TEXT,
    notes        TEXT NOT NULL DEFAULT '',
    photo_id     TEXT,
    sort         INTEGER NOT NULL DEFAULT 0,
    updated_at   TEXT NOT NULL,
    updated_by   TEXT NOT NULL,
    server_seq   INTEGER NOT NULL DEFAULT 0,
    deleted_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_items_seq ON items(server_seq);
CREATE INDEX IF NOT EXISTS idx_items_box ON items(box_id);

CREATE TABLE IF NOT EXISTS photos (
    id          TEXT PRIMARY KEY,
    sha256      TEXT NOT NULL UNIQUE,
    mime        TEXT NOT NULL DEFAULT 'image/jpeg',
    width       INTEGER NOT NULL DEFAULT 0,
    height      INTEGER NOT NULL DEFAULT 0,
    bytes       INTEGER NOT NULL DEFAULT 0,
    local_only  INTEGER NOT NULL DEFAULT 0,
    updated_at  TEXT NOT NULL,
    updated_by  TEXT NOT NULL,
    server_seq  INTEGER NOT NULL DEFAULT 0,
    deleted_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_photos_seq ON photos(server_seq);

CREATE TABLE IF NOT EXISTS mutations (
    client_id   TEXT NOT NULL,
    client_seq  INTEGER NOT NULL,
    entity      TEXT NOT NULL,
    entity_id   TEXT NOT NULL,
    op          TEXT NOT NULL,
    payload     TEXT NOT NULL,
    occurred_at       TEXT NOT NULL,
    actor_id          TEXT NOT NULL,
    applied_seq       INTEGER,
    reason            TEXT NOT NULL DEFAULT '',
    winner_updated_at TEXT NOT NULL DEFAULT '',
    winner_by         TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (client_id, client_seq)
);
CREATE INDEX IF NOT EXISTS idx_mutations_seq ON mutations(applied_seq);

CREATE TABLE IF NOT EXISTS barcode_cache (
    code         TEXT PRIMARY KEY,
    product_name TEXT NOT NULL DEFAULT '',
    image_url    TEXT NOT NULL DEFAULT '',
    fetched_at   TEXT NOT NULL,
    payload      TEXT NOT NULL DEFAULT ''
);
