// Package users implements user accounts and their management.
package users

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/oklog/ulid/v2"

	"github.com/Breee/kellerkind/internal/auth"
)

var (
	// ErrNotFound is returned when no matching user exists.
	ErrNotFound = errors.New("user not found")
	// ErrUsernameTaken is returned when a username is already in use.
	ErrUsernameTaken = errors.New("username already taken")
	// ErrLastAdmin is returned when a write would leave no administrator.
	ErrLastAdmin = errors.New("last administrator")
	// ErrMemberLimit is returned when the household has too many members.
	ErrMemberLimit = errors.New("member limit reached")
)

// MaxMembers is the number of non-admin accounts allowed.
const MaxMembers = 20

// User is an application account.
type User struct {
	ID           string
	Username     string
	DisplayName  string
	Role         string
	PasswordHash string
	Active       bool
	Locale       string
	UserHandle   string
	CreatedAt    time.Time
	LastSeenAt   sql.NullString
	TOTP         bool
}

// Identity converts the user into an auth identity.
func (u User) Identity() auth.Identity {
	return auth.Identity{
		ID: u.ID, Username: u.Username, DisplayName: u.DisplayName,
		Role: u.Role, Active: u.Active, PasswordHash: u.PasswordHash, Locale: u.Locale,
		UserHandle: u.UserHandle,
	}
}

// NormalizeUsername trims and lowercases a username.
func NormalizeUsername(username string) string {
	return strings.ToLower(strings.TrimSpace(username))
}

// ValidUsername reports whether username follows the account naming rule.
func ValidUsername(username string) bool {
	if len(username) < 3 || len(username) > 32 {
		return false
	}
	for _, r := range username {
		if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '.' && r != '_' && r != '-' {
			return false
		}
	}
	return true
}

// Store persists users in SQLite.
type Store struct{ db *sql.DB }

// NewStore creates a user store backed by db.
func NewStore(db *sql.DB) *Store { return &Store{db: db} }

// CreateParams describes a new user.
type CreateParams struct {
	Username    string
	DisplayName string
	Role        string
	Password    string
	Locale      string
}

// Create validates and inserts a new user. An empty password creates an
// account that can only be set up through a setup link.
func (s *Store) Create(ctx context.Context, params CreateParams) (User, error) {
	username := NormalizeUsername(params.Username)
	if !ValidUsername(username) {
		return User{}, errors.New("username must be 3-32 characters of a-z, 0-9, '.', '_' or '-'")
	}
	if !auth.IsValidRole(params.Role) {
		return User{}, fmt.Errorf("invalid role %q, must be admin or member", params.Role)
	}
	if len([]rune(params.DisplayName)) > 80 {
		return User{}, errors.New("display name must be at most 80 characters")
	}
	if params.Password != "" {
		if err := auth.ValidatePassword(params.Password); err != nil {
			return User{}, err
		}
	}
	if params.Role == auth.RoleMember {
		n, err := s.MemberCount(ctx)
		if err != nil {
			return User{}, err
		}
		if n >= MaxMembers {
			return User{}, ErrMemberLimit
		}
	}
	var hash any
	if params.Password != "" {
		value, err := auth.HashPassword(params.Password)
		if err != nil {
			return User{}, err
		}
		hash = value
	}
	displayName := strings.TrimSpace(params.DisplayName)
	if displayName == "" {
		displayName = username
	}
	locale := params.Locale
	if locale == "" {
		locale = "de"
	}
	id := ulid.Make().String()
	handle, err := randomToken(24)
	if err != nil {
		return User{}, err
	}
	_, err = s.db.ExecContext(ctx,
		`INSERT INTO users (id, username, display_name, role, password_hash, active, locale, user_handle, created_at)
		 VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
		id, username, displayName, params.Role, hash, locale, handle, time.Now().UTC().Format(time.RFC3339))
	if err != nil {
		if isUniqueViolation(err) {
			return User{}, ErrUsernameTaken
		}
		return User{}, fmt.Errorf("insert user: %w", err)
	}
	return s.GetByID(ctx, id)
}

const userColumns = `users.id, users.username, users.display_name, users.role, users.password_hash,
	users.active, users.locale, users.user_handle, users.created_at,
	(SELECT MAX(last_seen_at) FROM sessions WHERE sessions.user_id = users.id) AS last_seen_at,
	EXISTS(SELECT 1 FROM totp WHERE totp.user_id = users.id AND totp.confirmed_at != '') AS totp`

type scanner interface{ Scan(dest ...any) error }

func scanUser(row scanner) (User, error) {
	var user User
	var hash sql.NullString
	var totp int
	var created string
	err := row.Scan(&user.ID, &user.Username, &user.DisplayName, &user.Role, &hash,
		&user.Active, &user.Locale, &user.UserHandle, &created, &user.LastSeenAt, &totp)
	if err != nil {
		return User{}, fmt.Errorf("scan user: %w", err)
	}
	if user.CreatedAt, err = time.Parse(time.RFC3339, created); err != nil {
		return User{}, fmt.Errorf("scan user created_at: %w", err)
	}
	user.PasswordHash, user.TOTP = hash.String, totp != 0
	return user, nil
}

func (s *Store) queryOne(ctx context.Context, query string, args ...any) (User, error) {
	user, err := scanUser(s.db.QueryRowContext(ctx, query, args...))
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	}
	return user, err
}

// GetByID returns a user by id.
func (s *Store) GetByID(ctx context.Context, id string) (User, error) {
	return s.queryOne(ctx, "SELECT "+userColumns+" FROM users WHERE users.id = ?", id)
}

// GetByUsername returns a user by username.
func (s *Store) GetByUsername(ctx context.Context, username string) (User, error) {
	return s.queryOne(ctx, "SELECT "+userColumns+" FROM users WHERE users.username = ?", NormalizeUsername(username))
}

// GetByHandle resolves the opaque user handle carried by a discoverable
// passkey assertion.
func (s *Store) GetByHandle(ctx context.Context, handle string) (User, error) {
	if handle == "" {
		return User{}, ErrNotFound
	}
	return s.queryOne(ctx, "SELECT "+userColumns+" FROM users WHERE users.user_handle = ?", handle)
}

// List returns all users ordered by username.
func (s *Store) List(ctx context.Context) ([]User, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT "+userColumns+" FROM users ORDER BY users.username")
	if err != nil {
		return nil, fmt.Errorf("list users: %w", err)
	}
	defer rows.Close()
	users := make([]User, 0)
	for rows.Next() {
		user, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		users = append(users, user)
	}
	return users, rows.Err()
}

// Count returns the number of accounts.
func (s *Store) Count(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM users").Scan(&n)
	return n, err
}

// MemberCount returns the number of member accounts.
func (s *Store) MemberCount(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM users WHERE role = ?", auth.RoleMember).Scan(&n)
	return n, err
}

// ActiveAdmins counts the administrators who can still sign in.
func (s *Store) ActiveAdmins(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM users WHERE role = ? AND active = 1", auth.RoleAdmin).Scan(&n)
	return n, err
}

// AdminCount counts all administrators, active or not.
func (s *Store) AdminCount(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM users WHERE role = ?", auth.RoleAdmin).Scan(&n)
	return n, err
}

// SetActive enables or disables a user account.
func (s *Store) SetActive(ctx context.Context, id string, active bool) error {
	query, args := "UPDATE users SET active = ? WHERE id = ?", []any{active, id}
	if !active {
		query, args = query+lastActiveAdminGuard, append(args, auth.RoleAdmin, auth.RoleAdmin)
	}
	res, err := s.db.ExecContext(ctx, query, args...)
	return s.checkGuarded(ctx, id, res, err)
}

// SetRole changes a user's role.
func (s *Store) SetRole(ctx context.Context, id, role string) error {
	if !auth.IsValidRole(role) {
		return fmt.Errorf("invalid role %q", role)
	}
	query, args := "UPDATE users SET role = ? WHERE id = ?", []any{role, id}
	if role != auth.RoleAdmin {
		query, args = query+lastAdminGuard, append(args, auth.RoleAdmin, auth.RoleAdmin)
	}
	res, err := s.db.ExecContext(ctx, query, args...)
	return s.checkGuarded(ctx, id, res, err)
}

// SetLocale changes a user's UI language.
func (s *Store) SetLocale(ctx context.Context, id, locale string) error {
	if locale != "de" && locale != "en" {
		return errors.New("locale must be de or en")
	}
	res, err := s.db.ExecContext(ctx, "UPDATE users SET locale = ? WHERE id = ?", locale, id)
	return checkAffected(res, err)
}

// SetPassword replaces the password of a user.
func (s *Store) SetPassword(ctx context.Context, id, password string) error {
	if err := auth.ValidatePassword(password); err != nil {
		return err
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	res, err := s.db.ExecContext(ctx, "UPDATE users SET password_hash = ? WHERE id = ?", hash, id)
	return checkAffected(res, err)
}

// Delete removes a user; sessions, factors and setup links go with it.
func (s *Store) Delete(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, "DELETE FROM users WHERE id = ?"+lastAdminGuard, id, auth.RoleAdmin, auth.RoleAdmin)
	return s.checkGuarded(ctx, id, res, err)
}

// The guards make the last-admin rule atomic with the write (KK-SEC-05).
const (
	lastAdminGuard       = " AND NOT (role = ? AND (SELECT COUNT(*) FROM users WHERE role = ?) <= 1)"
	lastActiveAdminGuard = " AND NOT (role = ? AND active = 1 AND (SELECT COUNT(*) FROM users WHERE role = ? AND active = 1) <= 1)"
)

// checkGuarded tells a missing user apart from a write blocked by a guard.
func (s *Store) checkGuarded(ctx context.Context, id string, res sql.Result, err error) error {
	err = checkAffected(res, err)
	if !errors.Is(err, ErrNotFound) {
		return err
	}
	if _, getErr := s.GetByID(ctx, id); getErr != nil {
		return getErr
	}
	return ErrLastAdmin
}

// IdentityByID implements auth.UserLookup.
func (s *Store) IdentityByID(ctx context.Context, id string) (auth.Identity, error) {
	user, err := s.GetByID(ctx, id)
	if errors.Is(err, ErrNotFound) {
		return auth.Identity{}, auth.ErrUserNotFound
	}
	return user.Identity(), err
}

// IdentityByUsername implements auth.UserLookup.
func (s *Store) IdentityByUsername(ctx context.Context, username string) (auth.Identity, error) {
	user, err := s.GetByUsername(ctx, username)
	if errors.Is(err, ErrNotFound) {
		return auth.Identity{}, auth.ErrUserNotFound
	}
	return user.Identity(), err
}

func checkAffected(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func isUniqueViolation(err error) bool {
	return err != nil && strings.Contains(strings.ToLower(err.Error()), "unique constraint")
}
