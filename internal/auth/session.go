package auth

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/Breee/kellerkind/internal/tokens"
)

const (
	SessionCookieName       = "kellerkind_session"
	SecureSessionCookieName = "__Host-" + SessionCookieName
)

// Default session lifetimes in total and without activity.
const (
	SessionDuration    = 90 * 24 * time.Hour
	SessionIdleTimeout = 30 * 24 * time.Hour
)

var (
	ErrSessionNotFound    = errors.New("session not found")
	ErrUserNotFound       = errors.New("user not found")
	ErrInvalidCredentials = errors.New("invalid credentials")
)

// Identity is the user information required for authentication.
type Identity struct {
	ID           string
	Username     string
	DisplayName  string
	Role         string
	Locale       string
	UserHandle   string
	Active       bool
	PasswordHash string
	// TwoFactorSetupRequired restricts a session to account endpoints until
	// the user has set up a second factor required for their role.
	TwoFactorSetupRequired bool
}

func (i Identity) HasPermission(permission string) bool {
	return RoleHasPermission(i.Role, permission)
}

// UserLookup provides access to user records for authentication.
type UserLookup interface {
	IdentityByID(ctx context.Context, id string) (Identity, error)
	IdentityByUsername(ctx context.Context, username string) (Identity, error)
}

// Session is a server side session record. ID is only set on creation; the
// database keeps its hash in Key.
type Session struct {
	ID         string    `json:"-"`
	Kind       string    `json:"kind,omitempty"`
	Key        string    `json:"id"`
	UserID     string    `json:"-"`
	UserAgent  string    `json:"userAgent"`
	ExpiresAt  time.Time `json:"expiresAt"`
	CreatedAt  time.Time `json:"createdAt"`
	LastSeenAt time.Time `json:"lastSeenAt"`
}

const touchInterval = time.Minute
const maxUserAgentLength = 300

// SessionStore persists sessions in SQLite.
type SessionStore struct {
	db     *sql.DB
	maxAge time.Duration
	idle   time.Duration
	now    func() time.Time
}

// NewSessionStore creates a SessionStore backed by db.
func NewSessionStore(db *sql.DB) *SessionStore {
	return &SessionStore{db: db, maxAge: SessionDuration, idle: SessionIdleTimeout, now: func() time.Time { return time.Now().UTC() }}
}

// SetTimeouts overrides the total and idle lifetimes. Zero keeps the current value.
func (s *SessionStore) SetTimeouts(maxAge, idle time.Duration) {
	if maxAge > 0 {
		s.maxAge = maxAge
	}
	if idle > 0 {
		s.idle = idle
	}
}

// SetClock replaces the clock, for tests of expiry.
func (s *SessionStore) SetClock(now func() time.Time) { s.now = now }

// Now returns the store's current time.
func (s *SessionStore) Now() time.Time { return s.now() }

// Create stores a new session for the given user.
func (s *SessionStore) Create(ctx context.Context, userID string, userAgent string) (Session, error) {
	return s.create(ctx, userID, userAgent, time.Time{})
}

func (s *SessionStore) create(ctx context.Context, userID, userAgent string, signedIn time.Time) (Session, error) {
	id, err := randomToken(32)
	if err != nil {
		return Session{}, err
	}
	if len(userAgent) > maxUserAgentLength {
		userAgent = userAgent[:maxUserAgentLength]
	}
	now := s.now()
	if signedIn.IsZero() {
		signedIn = now
	}
	session := Session{
		ID: id, Key: tokens.Hash(id), UserID: userID, UserAgent: userAgent,
		ExpiresAt: now.Add(s.maxAge), CreatedAt: signedIn, LastSeenAt: now,
	}
	_, err = s.db.ExecContext(ctx,
		`INSERT INTO sessions (id, user_id, user_agent, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)`,
		session.Key, session.UserID, session.UserAgent, fmtTime(session.ExpiresAt), fmtTime(session.CreatedAt), fmtTime(session.LastSeenAt))
	if err != nil {
		return Session{}, fmt.Errorf("create session: %w", err)
	}
	return session, nil
}

const sessionColumns = "id, user_id, user_agent, expires_at, created_at, last_seen_at, kind"

func scanSession(row interface{ Scan(...any) error }) (Session, error) {
	var session Session
	var expires, created, seen string
	err := row.Scan(&session.Key, &session.UserID, &session.UserAgent, &expires, &created, &seen, &session.Kind)
	if err != nil {
		return Session{}, err
	}
	session.ExpiresAt, err = parseTime(expires)
	if err != nil {
		return Session{}, err
	}
	session.CreatedAt, err = parseTime(created)
	if err != nil {
		return Session{}, err
	}
	session.LastSeenAt, err = parseTime(seen)
	return session, err
}

func fmtTime(t time.Time) string { return t.UTC().Format(time.RFC3339) }

func parseTime(value string) (time.Time, error) { return time.Parse(time.RFC3339, value) }

func (s *SessionStore) expired(session Session, now time.Time) bool {
	if now.After(session.ExpiresAt) {
		return true
	}
	// Device sessions (ADR 0027) have a fixed lifetime and no idle timeout.
	return session.Kind != DeviceKind && now.After(session.LastSeenAt.Add(s.idle))
}

// Get returns the live session of a cookie value and records activity.
func (s *SessionStore) Get(ctx context.Context, id string) (Session, error) {
	session, err := scanSession(s.db.QueryRowContext(ctx,
		"SELECT "+sessionColumns+" FROM sessions WHERE id = ?", tokens.Hash(id)))
	if errors.Is(err, sql.ErrNoRows) {
		return Session{}, ErrSessionNotFound
	}
	if err != nil {
		return Session{}, fmt.Errorf("get session: %w", err)
	}
	now := s.now()
	if s.expired(session, now) {
		_ = s.DeleteKey(ctx, session.UserID, session.Key)
		return Session{}, ErrSessionNotFound
	}
	if now.Sub(session.LastSeenAt) >= touchInterval {
		if _, err := s.db.ExecContext(ctx, "UPDATE sessions SET last_seen_at = ? WHERE id = ?", fmtTime(now), session.Key); err != nil {
			return Session{}, fmt.Errorf("touch session: %w", err)
		}
		session.LastSeenAt = now
	}
	return session, nil
}

// List returns the live sessions of a user, most recently used first.
func (s *SessionStore) List(ctx context.Context, userID string) ([]Session, error) {
	rows, err := s.db.QueryContext(ctx,
		"SELECT "+sessionColumns+" FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC", userID)
	if err != nil {
		return nil, fmt.Errorf("list sessions: %w", err)
	}
	defer rows.Close()
	now := s.now()
	sessions := []Session{}
	for rows.Next() {
		session, err := scanSession(rows)
		if err != nil {
			return nil, fmt.Errorf("list sessions: %w", err)
		}
		if !s.expired(session, now) {
			sessions = append(sessions, session)
		}
	}
	return sessions, rows.Err()
}

// Delete removes the session of a cookie value.
func (s *SessionStore) Delete(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM sessions WHERE id = ?", tokens.Hash(id))
	return err
}

// DeleteKey removes one session of a user by its key.
func (s *SessionStore) DeleteKey(ctx context.Context, userID, key string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM sessions WHERE user_id = ? AND id = ?", userID, key)
	return err
}

// DeleteOthers removes all sessions of a user except the one with keepKey.
func (s *SessionStore) DeleteOthers(ctx context.Context, userID, keepKey string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM sessions WHERE user_id = ? AND id != ?", userID, keepKey)
	return err
}

// DeleteByUser removes all sessions of a user.
func (s *SessionStore) DeleteByUser(ctx context.Context, userID string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM sessions WHERE user_id = ?", userID)
	return err
}

func randomToken(size int) (string, error) {
	buf := make([]byte, size)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate random token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}
