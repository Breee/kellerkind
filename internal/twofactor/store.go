// Package twofactor implements TOTP as a second login factor.
package twofactor

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base32"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"github.com/Breee/kellerkind/internal/sealed"
	"github.com/pquerna/otp/totp"
)

var (
	// ErrAlreadyEnabled is returned when a confirmed secret exists.
	ErrAlreadyEnabled = errors.New("two-factor login is already enabled")
	// ErrInvalidCode is returned when a code does not match.
	ErrInvalidCode = errors.New("invalid code")
)

const (
	recoveryCodeCount = 8
	stepSeconds       = 30
)

// Store keeps TOTP secrets encrypted and recovery codes hashed.
type Store struct {
	db       *sql.DB
	box      *sealed.Box
	issuer   string
	passkeys *Passkeys
	now      func() time.Time
}

// NewStore keeps TOTP secrets sealed with the data key.
func NewStore(db *sql.DB, box *sealed.Box, issuer string) *Store {
	return &Store{db: db, box: box, issuer: issuer, now: time.Now}
}

// SetClock replaces the clock, for tests of TOTP.
func (s *Store) SetClock(now func() time.Time) { s.now = now }

func hashCode(code string) string {
	sum := sha256.Sum256([]byte(normalizeRecovery(code)))
	return hex.EncodeToString(sum[:])
}

func normalizeRecovery(code string) string {
	return strings.ToLower(strings.NewReplacer("-", "", " ", "").Replace(code))
}

// TOTPEnabled reports whether the user has a confirmed authenticator app.
func (s *Store) TOTPEnabled(ctx context.Context, userID string) (bool, error) {
	var n int
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM totp WHERE user_id = ? AND confirmed_at != ''`, userID).Scan(&n)
	return n > 0, err
}

// SetPasskeys lets the two-factor gate count passkeys as an enrolled factor.
func (s *Store) SetPasskeys(p *Passkeys) { s.passkeys = p }

// Enabled reports whether the user has a second factor: TOTP or a passkey.
func (s *Store) Enabled(ctx context.Context, userID string) (bool, error) {
	totp, err := s.TOTPEnabled(ctx, userID)
	if err != nil || totp || s.passkeys == nil {
		return totp, err
	}
	n, err := s.passkeys.Count(ctx, userID)
	return n > 0, err
}

// Begin creates a new unconfirmed secret and returns it with its otpauth URL.
func (s *Store) Begin(ctx context.Context, userID, account string) (secret, url string, err error) {
	enabled, err := s.TOTPEnabled(ctx, userID)
	if err != nil {
		return "", "", err
	}
	if enabled {
		return "", "", ErrAlreadyEnabled
	}
	key, err := totp.Generate(totp.GenerateOpts{Issuer: s.issuer, AccountName: account})
	if err != nil {
		return "", "", err
	}
	enc, err := s.box.Seal(key.Secret())
	if err != nil {
		return "", "", err
	}
	_, err = s.db.ExecContext(ctx,
		`INSERT INTO totp (user_id, secret_enc, confirmed_at, last_step, created_at) VALUES (?, ?, '', 0, ?)
		 ON CONFLICT(user_id) DO UPDATE SET secret_enc = excluded.secret_enc, last_step = 0, created_at = excluded.created_at`,
		userID, enc, s.now().UTC().Format(time.RFC3339))
	if err != nil {
		return "", "", err
	}
	return key.Secret(), key.URL(), nil
}

// checkTOTP validates code against the stored secret and rejects reuse.
func (s *Store) checkTOTP(ctx context.Context, userID, code string, confirmed bool) (bool, error) {
	var enc, confirmedAt string
	var lastStep int64
	err := s.db.QueryRowContext(ctx, `SELECT secret_enc, confirmed_at, last_step FROM totp WHERE user_id = ?`, userID).
		Scan(&enc, &confirmedAt, &lastStep)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if (confirmedAt != "") != confirmed {
		return false, nil
	}
	secret, err := s.box.Open(enc)
	if err != nil {
		return false, err
	}
	step, ok := matchedStep(code, secret, s.now())
	if !ok || step <= lastStep {
		return false, nil
	}
	_, err = s.db.ExecContext(ctx, `UPDATE totp SET last_step = ? WHERE user_id = ?`, step, userID)
	return err == nil, err
}

func matchedStep(code, secret string, now time.Time) (int64, bool) {
	for _, offset := range []int64{0, -1, 1} {
		at := now.Add(time.Duration(offset*stepSeconds) * time.Second)
		ok, _ := totp.ValidateCustom(code, secret, at, totp.ValidateOpts{Period: stepSeconds, Digits: 6})
		if ok {
			return at.Unix() / stepSeconds, true
		}
	}
	return 0, false
}

// Confirm activates the pending secret and returns fresh recovery codes,
// which are shown once and stored only as hashes.
func (s *Store) Confirm(ctx context.Context, userID, code string) ([]string, error) {
	ok, err := s.checkTOTP(ctx, userID, strings.TrimSpace(code), false)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrInvalidCode
	}
	codes := make([]string, recoveryCodeCount)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(ctx, `DELETE FROM recovery_codes WHERE user_id = ?`, userID); err != nil {
		return nil, err
	}
	for i := range codes {
		raw := make([]byte, 10)
		if _, err := rand.Read(raw); err != nil {
			return nil, err
		}
		c := strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw))
		codes[i] = c[:4] + "-" + c[4:8] + "-" + c[8:12] + "-" + c[12:16]
		if _, err := tx.ExecContext(ctx, `INSERT INTO recovery_codes (code_hash, user_id) VALUES (?, ?)`, hashCode(codes[i]), userID); err != nil {
			return nil, err
		}
	}
	// Keep the confirmation code usable once for the first login, but not twice.
	lastStep := s.now().Unix()/stepSeconds - 1
	if _, err := tx.ExecContext(ctx, `UPDATE totp SET confirmed_at = ?, last_step = ? WHERE user_id = ?`,
		s.now().UTC().Format(time.RFC3339), lastStep, userID); err != nil {
		return nil, err
	}
	return codes, tx.Commit()
}

// Verify accepts a current TOTP code or an unused recovery code.
func (s *Store) Verify(ctx context.Context, userID, code string) (bool, error) {
	code = strings.TrimSpace(code)
	if len(code) == 6 {
		return s.checkTOTP(ctx, userID, code, true)
	}
	res, err := s.db.ExecContext(ctx,
		`DELETE FROM recovery_codes WHERE user_id = ? AND code_hash = ?`, userID, hashCode(code))
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n == 1, err
}

// Disable removes the secret and all recovery codes.
func (s *Store) Disable(ctx context.Context, userID string) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM recovery_codes WHERE user_id = ?`, userID); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM totp WHERE user_id = ?`, userID)
	return err
}
