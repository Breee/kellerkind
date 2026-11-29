// Proof of concept: one-time setup link + passkey registration, then
// discoverable (usernameless) passkey login. Run from this directory with
// CGO_ENABLED=0.
package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	_ "modernc.org/sqlite"
)

const (
	addr        = ":8765"
	origin      = "http://localhost:8765"
	rpID        = "localhost"
	sessionTTL  = 5 * time.Minute
	setupTTL    = time.Hour
	cookieName  = "poc_session"
	vendorDir   = "node_modules/@simplewebauthn/browser/esm"
	staticDir   = "static"
	webAuthnErr = "webauthn ceremony rejected"
)

type server struct {
	db      *sql.DB
	wa      *webauthn.WebAuthn
	mu      sync.Mutex
	pending map[string]pending
}

type pending struct {
	kind    string
	data    webauthn.SessionData
	expires time.Time
}

type account struct {
	id          int64
	username    string
	credentials []webauthn.Credential
}

func (u account) WebAuthnID() []byte                         { return []byte(strconv.FormatInt(u.id, 10)) }
func (u account) WebAuthnName() string                       { return u.username }
func (u account) WebAuthnDisplayName() string                { return u.username }
func (u account) WebAuthnCredentials() []webauthn.Credential { return u.credentials }

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	dir, err := os.MkdirTemp("", "kellerkind-webauthn-poc-")
	if err != nil {
		return err
	}
	log.Printf("DB_DIR=%s", dir)

	db, err := sql.Open("sqlite", "file:"+filepath.Join(dir, "poc.db"))
	if err != nil {
		return err
	}
	defer db.Close()
	db.SetMaxOpenConns(1)

	if _, err = db.Exec(`
		CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE);
		CREATE TABLE setup_tokens (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL,
			expires_at TEXT NOT NULL, consumed_at TEXT);
		CREATE TABLE credentials (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
			credential_id BLOB NOT NULL, credential TEXT NOT NULL, UNIQUE(user_id, credential_id));
		CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL);
	`); err != nil {
		return fmt.Errorf("create schema: %w", err)
	}
	if _, err = db.Exec(`INSERT INTO users (id, username) VALUES (1, 'bree')`); err != nil {
		return fmt.Errorf("seed user: %w", err)
	}

	token, err := randomToken(32)
	if err != nil {
		return err
	}
	if _, err = db.Exec(`INSERT INTO setup_tokens (token_hash, user_id, expires_at) VALUES (?, 1, ?)`,
		hashToken(token), time.Now().UTC().Add(setupTTL).Format(time.RFC3339)); err != nil {
		return fmt.Errorf("seed setup token: %w", err)
	}

	wa, err := webauthn.New(&webauthn.Config{
		RPDisplayName: "Kellerkind WebAuthn PoC",
		RPID:          rpID,
		RPOrigins:     []string{origin},
	})
	if err != nil {
		return fmt.Errorf("configure webauthn: %w", err)
	}

	s := &server{db: db, wa: wa, pending: map[string]pending{}}
	log.Printf("SETUP_URL=%s/setup/%s", origin, token)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/me", s.me)
	mux.HandleFunc("POST /api/setup/{token}/passkey/begin", s.setupBegin)
	mux.HandleFunc("POST /api/setup/{token}/passkey", s.setupFinish)
	mux.HandleFunc("POST /api/passkey/begin", s.loginBegin)
	mux.HandleFunc("POST /api/passkey", s.loginFinish)
	mux.Handle("GET /vendor/", http.StripPrefix("/vendor/", http.FileServer(http.Dir(vendorDir))))
	mux.Handle("GET /static/", http.StripPrefix("/static/", http.FileServer(http.Dir(staticDir))))
	mux.HandleFunc("GET /setup/{token}", s.page)
	mux.HandleFunc("GET /login", s.page)
	mux.HandleFunc("GET /", s.page)

	log.Printf("LISTENING=%s", origin)
	return http.ListenAndServe(addr, mux)
}

func randomToken(n int) (string, error) {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (s *server) put(kind string, data *webauthn.SessionData) (string, error) {
	id, err := randomToken(24)
	if err != nil {
		return "", err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	for key, p := range s.pending {
		if now.After(p.expires) {
			delete(s.pending, key)
		}
	}
	s.pending[id] = pending{kind: kind, data: *data, expires: now.Add(sessionTTL)}
	return id, nil
}

// take makes each ceremony session usable exactly once and prevents a
// registration session from being replayed as a login session.
func (s *server) take(id, kind string) (webauthn.SessionData, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, ok := s.pending[id]
	delete(s.pending, id)
	if !ok || p.kind != kind || time.Now().After(p.expires) {
		return webauthn.SessionData{}, false
	}
	return p.data, true
}

func (s *server) setupUser(token string) (int64, error) {
	var id int64
	err := s.db.QueryRow(`SELECT user_id FROM setup_tokens WHERE token_hash = ?
		AND consumed_at IS NULL AND expires_at > ?`, hashToken(token),
		time.Now().UTC().Format(time.RFC3339)).Scan(&id)
	return id, err
}

func (s *server) loadUser(id int64) (account, error) {
	var u account
	if err := s.db.QueryRow(`SELECT id, username FROM users WHERE id = ?`, id).Scan(&u.id, &u.username); err != nil {
		return account{}, err
	}
	rows, err := s.db.Query(`SELECT credential FROM credentials WHERE user_id = ? ORDER BY id`, id)
	if err != nil {
		return account{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return account{}, err
		}
		var c webauthn.Credential
		if err := json.Unmarshal([]byte(raw), &c); err != nil {
			return account{}, err
		}
		u.credentials = append(u.credentials, c)
	}
	return u, rows.Err()
}

// The user handle is the user id encoded as decimal ASCII (as in Wedwise).
// A real app should store an opaque random handle per user instead.
func (s *server) userByHandle(handle []byte) (account, error) {
	id, err := strconv.ParseInt(string(handle), 10, 64)
	if err != nil {
		return account{}, err
	}
	return s.loadUser(id)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func fail(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func (s *server) page(w http.ResponseWriter, r *http.Request) {
	http.ServeFile(w, r, filepath.Join(staticDir, "index.html"))
}

func (s *server) me(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		fail(w, http.StatusUnauthorized, "no session")
		return
	}
	var username string
	err = s.db.QueryRow(`SELECT u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
		cookie.Value).Scan(&username)
	if err != nil {
		fail(w, http.StatusUnauthorized, "no session")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"username": username})
}

func (s *server) signIn(w http.ResponseWriter, tx *sql.Tx, userID int64) error {
	id, err := randomToken(32)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(`INSERT INTO sessions (id, user_id) VALUES (?, ?)`, id, userID); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    id,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})
	return nil
}

func (s *server) setupBegin(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	userID, err := s.setupUser(token)
	if err != nil {
		fail(w, http.StatusConflict, "setup link invalid, expired or already used")
		return
	}
	u, err := s.loadUser(userID)
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	options, session, err := s.wa.BeginRegistration(u, webauthn.WithAuthenticatorSelection(
		protocol.AuthenticatorSelection{
			ResidentKey:      protocol.ResidentKeyRequirementRequired,
			UserVerification: protocol.VerificationRequired,
		}))
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, err := s.put("register", session)
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	// CredentialCreation serializes with a top-level "publicKey" key for
	// navigator.credentials.create(); @simplewebauthn/browser expects the
	// inner PublicKeyCredentialCreationOptions object instead.
	writeJSON(w, http.StatusOK, map[string]any{"publicKey": options.Response, "sessionId": id})
}

type finishRequest struct {
	SessionID string          `json:"sessionId"`
	Response  json.RawMessage `json:"response"`
}

func (s *server) setupFinish(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	userID, err := s.setupUser(token)
	if err != nil {
		fail(w, http.StatusConflict, "setup link invalid, expired or already used")
		return
	}
	var req finishRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	session, ok := s.take(req.SessionID, "register")
	if !ok {
		fail(w, http.StatusBadRequest, "missing or reused registration session")
		return
	}
	u, err := s.loadUser(userID)
	if err != nil || !bytes.Equal(session.UserID, u.WebAuthnID()) {
		fail(w, http.StatusBadRequest, "registration session does not match setup link")
		return
	}
	parsed, err := protocol.ParseCredentialCreationResponseBytes(req.Response)
	if err != nil {
		fail(w, http.StatusBadRequest, webAuthnErr+": "+err.Error())
		return
	}
	credential, err := s.wa.CreateCredential(u, session, parsed)
	if err != nil {
		fail(w, http.StatusBadRequest, webAuthnErr+": "+err.Error())
		return
	}
	raw, err := json.Marshal(credential)
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}

	// Persist the credential and consume the setup link atomically.
	tx, err := s.db.Begin()
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback()
	if _, err = tx.Exec(`INSERT INTO credentials (user_id, credential_id, credential) VALUES (?, ?, ?)`,
		userID, credential.ID, string(raw)); err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	res, err := tx.Exec(`UPDATE setup_tokens SET consumed_at = ? WHERE token_hash = ?
		AND consumed_at IS NULL AND expires_at > ?`, time.Now().UTC().Format(time.RFC3339),
		hashToken(token), time.Now().UTC().Format(time.RFC3339))
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	n, err := res.RowsAffected()
	if err != nil || n != 1 {
		fail(w, http.StatusConflict, "setup link already used")
		return
	}
	if err = s.signIn(w, tx, userID); err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err = tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"username": u.username})
}

func (s *server) loginBegin(w http.ResponseWriter, r *http.Request) {
	options, session, err := s.wa.BeginDiscoverableLogin(webauthn.WithUserVerification(protocol.VerificationRequired))
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	id, err := s.put("login", session)
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	// Same unwrapping as setupBegin: CredentialAssertion has a "publicKey" key.
	writeJSON(w, http.StatusOK, map[string]any{"publicKey": options.Response, "sessionId": id})
}

func (s *server) loginFinish(w http.ResponseWriter, r *http.Request) {
	var req finishRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	session, ok := s.take(req.SessionID, "login")
	if !ok {
		fail(w, http.StatusBadRequest, "missing or reused login session")
		return
	}
	parsed, err := protocol.ParseCredentialRequestResponseBytes(req.Response)
	if err != nil {
		fail(w, http.StatusBadRequest, webAuthnErr+": "+err.Error())
		return
	}
	var found account
	handler := func(_, userHandle []byte) (webauthn.User, error) {
		u, err := s.userByHandle(userHandle)
		found = u
		return u, err
	}
	credential, err := s.wa.ValidateDiscoverableLogin(handler, session, parsed)
	if err != nil {
		fail(w, http.StatusBadRequest, webAuthnErr+": "+err.Error())
		return
	}
	if !parsed.Response.AuthenticatorData.Flags.UserVerified() {
		fail(w, http.StatusBadRequest, webAuthnErr+": user not verified")
		return
	}
	raw, err := json.Marshal(credential)
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	if _, err = s.db.Exec(`UPDATE credentials SET credential = ? WHERE user_id = ? AND credential_id = ?`,
		string(raw), found.id, credential.ID); err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	tx, err := s.db.Begin()
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	defer tx.Rollback()
	if err = s.signIn(w, tx, found.id); err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err = tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"username": found.username})
}
