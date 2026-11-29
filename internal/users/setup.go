package users

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"time"

	"github.com/Breee/kellerkind/internal/auth"
)

// SetupTokenTTL is how long a setup link stays valid.
const SetupTokenTTL = 7 * 24 * time.Hour

func randomToken(size int) (string, error) {
	buf := make([]byte, size)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("random token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// Only the hash of a token is stored.
func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// CreateSetupToken issues a one-time token that lets the user choose a
// password. Earlier tokens of the same user stop working.
func (s *Store) CreateSetupToken(ctx context.Context, userID string) (string, error) {
	token, err := randomToken(32)
	if err != nil {
		return "", err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(ctx, "DELETE FROM setup_tokens WHERE user_id = ?", userID); err != nil {
		return "", fmt.Errorf("clear setup tokens: %w", err)
	}
	now := time.Now().UTC()
	if _, err := tx.ExecContext(ctx,
		"INSERT INTO setup_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
		hashToken(token), userID, now.Add(SetupTokenTTL).Format(time.RFC3339), now.Format(time.RFC3339)); err != nil {
		return "", fmt.Errorf("insert setup token: %w", err)
	}
	return token, tx.Commit()
}

// SetupUser returns the active user a valid setup token belongs to.
func (s *Store) SetupUser(ctx context.Context, token string) (User, error) {
	return s.queryOne(ctx,
		"SELECT "+userColumns+` FROM users WHERE users.active = 1 AND users.id = (
			SELECT user_id FROM setup_tokens WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?)`,
		hashToken(token), time.Now().UTC().Format(time.RFC3339))
}

// ConsumeSetupTokenTx consumes a still-valid token inside tx. Callers pair it
// with the credential insert so setup can never half succeed. ErrNotFound
// means the link was already used or expired.
func (s *Store) ConsumeSetupTokenTx(ctx context.Context, tx *sql.Tx, token string) error {
	res, err := tx.ExecContext(ctx,
		"UPDATE setup_tokens SET consumed_at = ? WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?",
		time.Now().UTC().Format(time.RFC3339), hashToken(token), time.Now().UTC().Format(time.RFC3339))
	if err != nil {
		return fmt.Errorf("consume setup token: %w", err)
	}
	return checkAffected(res, nil)
}

// RedeemSetupToken sets the password, consumes the token and ends all sessions.
func (s *Store) RedeemSetupToken(ctx context.Context, token, password string) (User, error) {
	if err := auth.ValidatePassword(password); err != nil {
		return User{}, err
	}
	user, err := s.SetupUser(ctx, token)
	if err != nil {
		return User{}, err
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return User{}, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return User{}, fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	res, err := tx.ExecContext(ctx,
		"UPDATE setup_tokens SET consumed_at = ? WHERE token_hash = ? AND consumed_at IS NULL",
		time.Now().UTC().Format(time.RFC3339), hashToken(token))
	if err != nil {
		return User{}, fmt.Errorf("consume setup token: %w", err)
	}
	if err := checkAffected(res, nil); err != nil {
		return User{}, err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE users SET password_hash = ? WHERE id = ?", hash, user.ID); err != nil {
		return User{}, fmt.Errorf("update password: %w", err)
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id = ?", user.ID); err != nil {
		return User{}, fmt.Errorf("clear sessions: %w", err)
	}
	return user, tx.Commit()
}
