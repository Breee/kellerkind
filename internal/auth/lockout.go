package auth

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"time"
)

// Ten failures within the window lock a key for the same window.
const (
	LockoutFailures = 10
	LockoutWindow   = 15 * time.Minute
)

// Lockouts counts failed logins per account and per client address.
type Lockouts struct {
	db  *sql.DB
	now func() time.Time
}

// NewLockouts creates the lockout store.
func NewLockouts(db *sql.DB) *Lockouts { return &Lockouts{db: db, now: time.Now} }

// SetClock replaces the clock, for tests of lockouts.
func (l *Lockouts) SetClock(now func() time.Time) { l.now = now }

// UserKey returns the lockout key for an account name.
func UserKey(username string) string {
	return "u:" + hashKey(strings.ToLower(strings.TrimSpace(username)))
}

// IPKey returns the lockout key for a client address.
func IPKey(ip string) string { return "ip:" + hashKey(ip) }

func hashKey(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:16])
}

// Locked returns how long the key stays locked, or zero.
func (l *Lockouts) Locked(ctx context.Context, key string) (time.Duration, error) {
	var until int64
	err := l.db.QueryRowContext(ctx, `SELECT locked_until FROM login_attempts WHERE key = ?`, key).Scan(&until)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	return max(time.UnixMilli(until).Sub(l.now()), 0), nil
}

// Fail records a wrong login and returns the resulting lock time.
func (l *Lockouts) Fail(ctx context.Context, key string) (time.Duration, error) {
	now := l.now()
	var failures int
	err := l.db.QueryRowContext(ctx, `
		INSERT INTO login_attempts (key, failures, locked_until, updated_at) VALUES (?, 1, 0, ?)
		ON CONFLICT (key) DO UPDATE SET
			failures     = CASE WHEN updated_at < ? THEN 1 ELSE failures + 1 END,
			updated_at   = excluded.updated_at,
			locked_until = CASE WHEN updated_at < ? THEN 0 ELSE locked_until END
		RETURNING failures`,
		key, now.UnixMilli(), now.Add(-LockoutWindow).UnixMilli(), now.Add(-LockoutWindow).UnixMilli(),
	).Scan(&failures)
	if err != nil {
		return 0, err
	}
	var lock time.Duration
	if failures >= LockoutFailures {
		lock = LockoutWindow
		if _, err := l.db.ExecContext(ctx, `UPDATE login_attempts SET locked_until = ?, failures = 0 WHERE key = ?`, now.Add(lock).UnixMilli(), key); err != nil {
			return 0, err
		}
	}
	_, _ = l.db.ExecContext(ctx, `DELETE FROM login_attempts WHERE updated_at < ?`, now.Add(-LockoutWindow).UnixMilli())
	return lock, nil
}

// Reset forgets the failures of a key after a successful login.
func (l *Lockouts) Reset(ctx context.Context, keys ...string) error {
	for _, key := range keys {
		if _, err := l.db.ExecContext(ctx, `DELETE FROM login_attempts WHERE key = ?`, key); err != nil {
			return err
		}
	}
	return nil
}
