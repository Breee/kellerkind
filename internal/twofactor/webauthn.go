package twofactor

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
)

const (
	challengeTTL = 5 * time.Minute
	maxKeys      = 10
	maxKeyName   = 60
)

var (
	ErrNoKeys       = errors.New("no passkeys registered")
	ErrTooManyKeys  = errors.New("too many passkeys")
	ErrInvalidState = errors.New("invalid or reused passkey ceremony")
	// ErrPasskeysUnavailable is returned when BASE_URL has an IP host: WebAuthn
	// requires a domain as relying party ID, so no ceremony can be configured.
	ErrPasskeysUnavailable = errors.New("passkeys need a host name")
)

// Key describes a registered passkey as returned by the API.
type Key struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	CreatedAt  string `json:"created_at"`
	LastUsedAt any    `json:"last_used_at"`
}

type pendingCeremony struct {
	kind    string
	data    webauthn.SessionData
	expires time.Time
}

type dbtx interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

// Passkeys manages WebAuthn credentials and their in-flight ceremonies.
// Ceremony state is server-side, single-use and short-lived; credentials are
// persisted in SQLite together with a queryable credential id.
type Passkeys struct {
	db        *sql.DB
	wa        *webauthn.WebAuthn
	available bool
	now       func() time.Time
	mu        sync.Mutex
	pending   map[string]pendingCeremony
}

// NewPasskeys configures WebAuthn for the installation at baseURL. The RP id
// is the host without a port; the RP origin is the full base URL, including a
// non-default port such as https://host:8443.
func NewPasskeys(db *sql.DB, baseURL, displayName string) (*Passkeys, error) {
	u, err := url.Parse(baseURL)
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return nil, errors.New("webauthn: BASE_URL must be an absolute http or https URL")
	}
	if displayName == "" {
		displayName = "Kellerkind"
	}
	p := &Passkeys{
		db: db, now: time.Now, pending: make(map[string]pendingCeremony),
		available: net.ParseIP(u.Hostname()) == nil,
	}
	if !p.available {
		// An IP literal is not a valid relying party ID (WebAuthn §5.4.2).
		// Keep the server running and let the API report passkeys as disabled.
		return p, nil
	}
	wa, err := webauthn.New(&webauthn.Config{
		RPID:          u.Hostname(),
		RPDisplayName: displayName,
		RPOrigins:     []string{u.Scheme + "://" + u.Host},
	})
	if err != nil {
		return nil, err
	}
	p.wa = wa
	return p, nil
}

// Available reports whether WebAuthn could be configured for BASE_URL.
func (p *Passkeys) Available() bool { return p.available }

// SetClock replaces the clock, for tests of ceremony expiry.
func (p *Passkeys) SetClock(now func() time.Time) { p.now = now }

// RPID is the relying party id derived from BASE_URL (host, no port).
func (p *Passkeys) RPID() string {
	if p.wa == nil {
		return ""
	}
	return p.wa.Config.RPID
}

// RPOrigins is the full public origin, including a non-default port.
func (p *Passkeys) RPOrigins() []string {
	if p.wa == nil {
		return nil
	}
	return p.wa.Config.RPOrigins
}

type passkeyUser struct {
	id          string
	handle      string
	name        string
	credentials []webauthn.Credential
}

func (u passkeyUser) WebAuthnID() []byte                         { return []byte(u.handle) }
func (u passkeyUser) WebAuthnName() string                       { return u.name }
func (u passkeyUser) WebAuthnDisplayName() string                { return u.name }
func (u passkeyUser) WebAuthnCredentials() []webauthn.Credential { return u.credentials }

func (p *Passkeys) load(ctx context.Context, exec dbtx, userID, handle, name string) (passkeyUser, error) {
	u := passkeyUser{id: userID, handle: handle, name: name}
	rows, err := exec.QueryContext(ctx,
		`SELECT credential FROM webauthn_credentials WHERE user_id = ? ORDER BY id`, userID)
	if err != nil {
		return passkeyUser{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return passkeyUser{}, err
		}
		var credential webauthn.Credential
		if err := json.Unmarshal([]byte(raw), &credential); err != nil {
			return passkeyUser{}, fmt.Errorf("decode credential: %w", err)
		}
		u.credentials = append(u.credentials, credential)
	}
	return u, rows.Err()
}

func (p *Passkeys) userByHandle(ctx context.Context, handle []byte) (passkeyUser, error) {
	var id, name, stored string
	err := p.db.QueryRowContext(ctx,
		"SELECT id, username, user_handle FROM users WHERE user_handle = ? AND active = 1", string(handle)).
		Scan(&id, &name, &stored)
	if err != nil {
		return passkeyUser{}, err
	}
	return p.load(ctx, p.db, id, stored, name)
}

func (p *Passkeys) put(kind string, session *webauthn.SessionData) (string, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	id := base64.RawURLEncoding.EncodeToString(buf)
	now := p.now()
	p.mu.Lock()
	defer p.mu.Unlock()
	for key, pending := range p.pending {
		if now.After(pending.expires) {
			delete(p.pending, key)
		}
	}
	p.pending[id] = pendingCeremony{kind: kind, data: *session, expires: now.Add(challengeTTL)}
	return id, nil
}

// take consumes a ceremony exactly once and checks that it is used for the
// operation it was created for.
func (p *Passkeys) take(id, kind string) (webauthn.SessionData, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	pending, ok := p.pending[id]
	delete(p.pending, id)
	if !ok || pending.kind != kind || p.now().After(pending.expires) {
		return webauthn.SessionData{}, false
	}
	return pending.data, true
}

// BeginRegister returns creation options for a resident, user-verified key.
func (p *Passkeys) BeginRegister(ctx context.Context, userID, handle, name string) (*protocol.CredentialCreation, string, error) {
	if p.wa == nil {
		return nil, "", ErrPasskeysUnavailable
	}
	u, err := p.load(ctx, p.db, userID, handle, name)
	if err != nil {
		return nil, "", err
	}
	if len(u.credentials) >= maxKeys {
		return nil, "", ErrTooManyKeys
	}
	exclude := make([]protocol.CredentialDescriptor, 0, len(u.credentials))
	for _, credential := range u.credentials {
		exclude = append(exclude, credential.Descriptor())
	}
	options, session, err := p.wa.BeginRegistration(u,
		webauthn.WithAuthenticatorSelection(protocol.AuthenticatorSelection{
			ResidentKey:      protocol.ResidentKeyRequirementRequired,
			UserVerification: protocol.VerificationRequired,
		}),
		webauthn.WithExclusions(exclude),
	)
	if err != nil {
		return nil, "", err
	}
	id, err := p.put("register", session)
	return options, id, err
}

// VerifyRegister verifies a creation response. The caller persists the
// credential, so setup can put the insert and token consumption in one tx.
func (p *Passkeys) VerifyRegister(ctx context.Context, userID string, session webauthn.SessionData, response []byte) (*webauthn.Credential, error) {
	if p.wa == nil {
		return nil, ErrPasskeysUnavailable
	}
	handle := string(session.UserID)
	u, err := p.load(ctx, p.db, userID, handle, "")
	if err != nil {
		return nil, err
	}
	parsed, err := protocol.ParseCredentialCreationResponseBytes(response)
	if err != nil {
		return nil, err
	}
	return p.wa.CreateCredential(u, session, parsed)
}

// InsertCredential stores the whole credential JSON plus queryable columns.
func (p *Passkeys) InsertCredential(ctx context.Context, exec dbtx, userID, handle, name string, credential *webauthn.Credential) (int64, string, error) {
	if p.wa == nil {
		return 0, "", ErrPasskeysUnavailable
	}
	raw, err := json.Marshal(credential)
	if err != nil {
		return 0, "", err
	}
	name = strings.TrimSpace(name)
	if len([]rune(name)) > maxKeyName {
		name = string([]rune(name)[:maxKeyName])
	}
	created := p.now().UTC().Format(time.RFC3339)
	res, err := exec.ExecContext(ctx,
		`INSERT INTO webauthn_credentials (user_id, name, credential, credential_id, rpid, user_handle, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		userID, name, string(raw), credential.ID, p.wa.Config.RPID, handle, created)
	if err != nil {
		return 0, "", err
	}
	id, err := res.LastInsertId()
	return id, created, err
}

// BeginDiscoverableLogin returns assertion options with no user id and no
// allowCredentials, so the authenticator chooses the credential.
func (p *Passkeys) BeginDiscoverableLogin() (*protocol.CredentialAssertion, string, error) {
	if p.wa == nil {
		return nil, "", ErrPasskeysUnavailable
	}
	options, session, err := p.wa.BeginDiscoverableLogin(webauthn.WithUserVerification(protocol.VerificationRequired))
	if err != nil {
		return nil, "", err
	}
	id, err := p.put("login", session)
	return options, id, err
}

// VerifyLogin resolves the account from the assertion's opaque user handle and
// verifies the assertion. It rejects a response without the UV flag even if
// the library's own verification succeeded.
func (p *Passkeys) VerifyLogin(ctx context.Context, session webauthn.SessionData, response []byte) (string, *webauthn.Credential, error) {
	if p.wa == nil {
		return "", nil, ErrPasskeysUnavailable
	}
	parsed, err := protocol.ParseCredentialRequestResponseBytes(response)
	if err != nil {
		return "", nil, err
	}
	var found passkeyUser
	handler := func(_, userHandle []byte) (webauthn.User, error) {
		u, err := p.userByHandle(ctx, userHandle)
		found = u
		return u, err
	}
	credential, err := p.wa.ValidateDiscoverableLogin(handler, session, parsed)
	if err != nil {
		return "", nil, err
	}
	if !parsed.Response.AuthenticatorData.Flags.UserVerified() || credential.Authenticator.CloneWarning {
		return "", nil, errors.New("passkey: user not verified or cloned authenticator")
	}
	return found.id, credential, nil
}

// UpdateCredential writes back sign count, backup state and last use after a
// successful assertion, so none of that state can roll back.
func (p *Passkeys) UpdateCredential(ctx context.Context, userID string, credential *webauthn.Credential) error {
	raw, err := json.Marshal(credential)
	if err != nil {
		return err
	}
	_, err = p.db.ExecContext(ctx,
		`UPDATE webauthn_credentials SET credential = ?, last_used_at = ? WHERE user_id = ? AND credential_id = ?`,
		string(raw), p.now().UTC().Format(time.RFC3339), userID, credential.ID)
	return err
}

// List returns the user's passkeys in creation order.
func (p *Passkeys) List(ctx context.Context, userID string) ([]Key, error) {
	rows, err := p.db.QueryContext(ctx,
		`SELECT id, name, created_at, last_used_at FROM webauthn_credentials WHERE user_id = ? ORDER BY id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keys := []Key{}
	for rows.Next() {
		var key Key
		var used sql.NullString
		if err := rows.Scan(&key.ID, &key.Name, &key.CreatedAt, &used); err != nil {
			return nil, err
		}
		if used.Valid {
			key.LastUsedAt = used.String
		}
		keys = append(keys, key)
	}
	return keys, rows.Err()
}

// Count returns the number of passkeys of a user.
func (p *Passkeys) Count(ctx context.Context, userID string) (int, error) {
	var n int
	err := p.db.QueryRowContext(ctx,
		"SELECT COUNT(*) FROM webauthn_credentials WHERE user_id = ?", userID).Scan(&n)
	return n, err
}

// Delete removes one passkey of the user.
func (p *Passkeys) Delete(ctx context.Context, userID string, id int64) (bool, error) {
	res, err := p.db.ExecContext(ctx,
		"DELETE FROM webauthn_credentials WHERE user_id = ? AND id = ?", userID, id)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}
