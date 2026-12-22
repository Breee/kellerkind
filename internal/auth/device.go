package auth

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/Breee/kellerkind/internal/httpx"
	"github.com/Breee/kellerkind/internal/tokens"
)

// ADR 0027: device-code login for the CLI and MCP clients.
const (
	DeviceRequestLifetime = 10 * time.Minute
	DeviceTokenLifetime   = 24 * time.Hour
	DevicePollSeconds     = 2
	DeviceKind            = "device"
	maxDeviceNameLength   = 80
	userCodeAlphabet      = "BCDFGHJKLMNPQRSTVWXZ23456789"
)

// DeviceStore keeps device login requests and the sessions they create.
type DeviceStore struct {
	db  *sql.DB
	now func() time.Time
}

// NewDeviceStore creates a store backed by db.
func NewDeviceStore(db *sql.DB) *DeviceStore {
	return &DeviceStore{db: db, now: func() time.Time { return time.Now().UTC() }}
}

func userCode() (string, error) {
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	out := make([]byte, 0, 9)
	for i, b := range buf {
		if i == 4 {
			out = append(out, '-')
		}
		out = append(out, userCodeAlphabet[int(b)%len(userCodeAlphabet)])
	}
	return string(out), nil
}

// Begin opens a request. It returns the secret device code (given to the client
// once) and the short user code (typed in the browser).
func (d *DeviceStore) Begin(ctx context.Context, name string) (deviceCode, code string, err error) {
	if deviceCode, err = randomToken(32); err != nil {
		return "", "", err
	}
	if code, err = userCode(); err != nil {
		return "", "", err
	}
	name = strings.TrimSpace(name)
	if len(name) > maxDeviceNameLength {
		name = name[:maxDeviceNameLength]
	}
	now := d.now()
	_, err = d.db.ExecContext(ctx,
		`INSERT INTO device_requests (device_key, user_code, name, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
		tokens.Hash(deviceCode), code, name, fmtTime(now.Add(DeviceRequestLifetime)), fmtTime(now))
	if err != nil {
		return "", "", err
	}
	return deviceCode, code, nil
}

// ErrDeviceUnknown is returned for an unknown, expired or used user code.
var ErrDeviceUnknown = errors.New("unknown device code")

// Approve binds a pending request to the signed-in user. The user code is
// single-use: after approval it no longer matches a pending request.
func (d *DeviceStore) Approve(ctx context.Context, userID, code string) error {
	code = strings.ToUpper(strings.TrimSpace(code))
	var key, expires string
	err := d.db.QueryRowContext(ctx,
		`SELECT device_key, expires_at FROM device_requests WHERE user_code = ? AND user_id IS NULL`, code).
		Scan(&key, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrDeviceUnknown
	}
	if err != nil {
		return err
	}
	if exp, perr := parseTime(expires); perr != nil || d.now().After(exp) {
		return ErrDeviceUnknown
	}
	res, err := d.db.ExecContext(ctx,
		`UPDATE device_requests SET user_id = ? WHERE device_key = ? AND user_id IS NULL`, userID, key)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrDeviceUnknown
	}
	return nil
}

// ErrDevicePending is returned while the user has not approved yet.
var ErrDevicePending = errors.New("device login pending")

// Redeem returns the bearer token once the request is approved. The token is
// minted on the first poll after approval; the request row is then deleted, so
// the device code works exactly once.
func (d *DeviceStore) Redeem(ctx context.Context, deviceCode string) (string, error) {
	key := tokens.Hash(deviceCode)
	tx, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback() }()
	var userID sql.NullString
	var name, expires string
	err = tx.QueryRowContext(ctx, `SELECT user_id, name, expires_at FROM device_requests WHERE device_key = ?`, key).
		Scan(&userID, &name, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrDeviceUnknown
	}
	if err != nil {
		return "", err
	}
	if exp, perr := parseTime(expires); perr != nil || d.now().After(exp) {
		return "", ErrDeviceUnknown
	}
	if !userID.Valid {
		return "", ErrDevicePending
	}
	token, err := randomToken(32)
	if err != nil {
		return "", err
	}
	now := d.now()
	if _, err = tx.ExecContext(ctx,
		`INSERT INTO sessions (id, user_id, user_agent, expires_at, created_at, last_seen_at, kind, name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		tokens.Hash(token), userID.String, "device", fmtTime(now.Add(DeviceTokenLifetime)), fmtTime(now), fmtTime(now), DeviceKind, name); err != nil {
		return "", err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM device_requests WHERE device_key = ?`, key); err != nil {
		return "", err
	}
	if err = tx.Commit(); err != nil {
		return "", err
	}
	return token, nil
}

// HandleBegin starts a device login. The name is shown to the user.
func (d *DeviceStore) HandleBegin(verificationURL string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Name string `json:"name"`
		}
		if !httpx.DecodeJSON(w, r, &req) {
			return
		}
		deviceCode, code, err := d.Begin(r.Context(), req.Name)
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"deviceCode": deviceCode, "userCode": code, "verificationUrl": verificationURL,
			"interval": DevicePollSeconds, "expiresIn": int(DeviceRequestLifetime.Seconds()),
		})
	}
}

// Lookup returns the device name for a pending, unexpired user code so the
// approval page can show what is being approved before the user confirms.
func (d *DeviceStore) Lookup(ctx context.Context, code string) (string, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	var name, expires string
	err := d.db.QueryRowContext(ctx,
		`SELECT name, expires_at FROM device_requests WHERE user_code = ? AND user_id IS NULL`, code).
		Scan(&name, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrDeviceUnknown
	}
	if err != nil {
		return "", err
	}
	if exp, perr := parseTime(expires); perr != nil || d.now().After(exp) {
		return "", ErrDeviceUnknown
	}
	return name, nil
}

// HandleLookup reports the device name for a user code (signed-in only).
func (d *DeviceStore) HandleLookup(w http.ResponseWriter, r *http.Request) {
	name, err := d.Lookup(r.Context(), r.URL.Query().Get("userCode"))
	if errors.Is(err, ErrDeviceUnknown) {
		httpx.NotFound(w, "This code is unknown or has expired.")
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"name": name})
}

// HandleApprove binds a user code to the signed-in user (browser side).
func (d *DeviceStore) HandleApprove(w http.ResponseWriter, r *http.Request) {
	identity, ok := IdentityFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	var req struct {
		UserCode string `json:"userCode"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if err := d.Approve(r.Context(), identity.ID, req.UserCode); err != nil {
		if errors.Is(err, ErrDeviceUnknown) {
			httpx.NotFound(w, "This code is unknown or has expired.")
			return
		}
		httpx.Internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// HandleToken is polled by the device. 202 while pending, 200 with the token
// once approved, 404 when the code is unknown, expired or already used.
func (d *DeviceStore) HandleToken(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DeviceCode string `json:"deviceCode"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	token, err := d.Redeem(r.Context(), req.DeviceCode)
	switch {
	case errors.Is(err, ErrDevicePending):
		httpx.WriteJSON(w, http.StatusAccepted, map[string]any{"error": "authorization_pending"})
	case errors.Is(err, ErrDeviceUnknown):
		httpx.NotFound(w, "This device login is unknown or has expired.")
	case err != nil:
		httpx.Internal(w, err)
	default:
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"token": token})
	}
}

// HandleRevoke ends the bearer session that made the request.
func (s *Service) HandleRevoke(w http.ResponseWriter, r *http.Request) {
	session, ok := SessionFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	// Session.Key is already the stored hash, so delete by key, not by token.
	if err := s.sessions.DeleteKey(r.Context(), session.UserID, session.Key); err != nil {
		httpx.Internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
