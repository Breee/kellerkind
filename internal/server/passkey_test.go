package server_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"github.com/descope/virtualwebauthn"

	"github.com/Breee/kellerkind/internal/configuration"
	"github.com/Breee/kellerkind/internal/database"
	"github.com/Breee/kellerkind/internal/server"
)

const proxyBaseURL = "https://kellerkind.local:8443"

// newBaseURLHarness runs the real server with a chosen public BASE_URL while
// the test server itself stays plain HTTP.
func newBaseURLHarness(t *testing.T, baseURL, bootstrap, require2FA string) (*httptest.Server, *sql.DB, string) {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("SESSION_SECRET", "0123456789abcdef")
	t.Setenv("DATA_KEY", strings.Repeat("d", 64))
	t.Setenv("BASE_URL", baseURL)
	t.Setenv("OFF_BASE_URL", "http://127.0.0.1:1")
	t.Setenv("DATA_DIR", dir)
	t.Setenv("LISTEN", ":0")
	t.Setenv("DEFAULT_LOCALE", "de")
	t.Setenv("BOOTSTRAP_ADMIN", bootstrap)
	t.Setenv("REQUIRE_TWO_FACTOR", require2FA)
	t.Setenv("TRUST_PROXY_HEADERS", "")
	cfg, err := configuration.Load()
	if err != nil {
		t.Fatal(err)
	}
	db, err := database.Open(cfg.DatabasePath)
	if err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	s, err := server.New(cfg, db)
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(func() {
		ts.Close()
		_ = db.Close()
	})
	token := ""
	if u, err := url.Parse(s.SetupURL); err == nil {
		token = strings.TrimPrefix(u.Path, "/setup/")
	}
	return ts, db, token
}

// newProxyHarness runs the server behind a TLS-terminating proxy origin:
// BASE_URL has a non-default port, while the test server itself is plain HTTP.
func newProxyHarness(t *testing.T, bootstrap, require2FA string) (*httptest.Server, *sql.DB, string) {
	t.Helper()
	return newBaseURLHarness(t, proxyBaseURL, bootstrap, require2FA)
}

type beginResult struct {
	SessionID string          `json:"session_id"`
	Options   json.RawMessage `json:"options"`
}

func beginCeremony(t *testing.T, client *http.Client, endpoint string) beginResult {
	t.Helper()
	got := call(t, client, http.MethodPost, endpoint, nil, map[string]string{"Origin": proxyBaseURL})
	if got.status != http.StatusOK {
		t.Fatalf("%s: %d %s", endpoint, got.status, got.body)
	}
	var result beginResult
	if err := json.Unmarshal(got.body, &result); err != nil {
		t.Fatal(err)
	}
	if result.SessionID == "" || len(result.Options) == 0 {
		t.Fatalf("empty ceremony: %s", got.body)
	}
	// The browser gets the inner options object, never a {publicKey:...} wrapper.
	if bytes := result.Options; !strings.HasPrefix(string(bytes), "{") || strings.Contains(string(bytes), `"publicKey"`) {
		t.Fatalf("wrapped options: %s", bytes)
	}
	return result
}

func proxyRP() virtualwebauthn.RelyingParty {
	return virtualwebauthn.RelyingParty{Name: "Kellerkind", ID: "kellerkind.local", Origin: proxyBaseURL}
}

// TestPasskeyLifecycle runs a real register + discoverable-login ceremony with
// a software authenticator over the HTTP routes, then manages the credential.
func TestPasskeyLifecycle(t *testing.T) {
	ts, db, setupToken := newProxyHarness(t, "bree", "")
	client := newClient(t)

	begin := beginCeremony(t, client, ts.URL+"/api/setup/"+setupToken+"/passkey/begin")
	var creation struct {
		RP struct {
			ID string `json:"id"`
		} `json:"rp"`
		Select struct {
			ResidentKey      string `json:"residentKey"`
			UserVerification string `json:"userVerification"`
		} `json:"authenticatorSelection"`
	}
	if err := json.Unmarshal(begin.Options, &creation); err != nil {
		t.Fatal(err)
	}
	if creation.RP.ID != "kellerkind.local" || creation.Select.ResidentKey != "required" ||
		creation.Select.UserVerification != "required" {
		t.Fatalf("creation options: %s", begin.Options)
	}

	authenticator := virtualwebauthn.NewAuthenticator()
	credential := virtualwebauthn.NewCredential(virtualwebauthn.KeyTypeEC2)
	attestationOptions, err := virtualwebauthn.ParseAttestationOptions(string(begin.Options))
	if err != nil {
		t.Fatal(err)
	}
	attestation := virtualwebauthn.CreateAttestationResponse(proxyRP(), authenticator, credential, *attestationOptions)

	finishBody := map[string]any{
		"session_id": begin.SessionID, "name": "Phone", "credential": json.RawMessage(attestation),
	}
	finish := call(t, client, http.MethodPost, ts.URL+"/api/setup/"+setupToken+"/passkey", finishBody,
		map[string]string{"Origin": proxyBaseURL})
	if finish.status != http.StatusOK || finish.json["signed_in"] != true || finish.json["two_factor_setup_required"] != false {
		t.Fatalf("setup finish: %d %s", finish.status, finish.body)
	}
	if cookie := finish.header.Get("Set-Cookie"); !strings.Contains(cookie, "__Host-kellerkind_session=") ||
		!strings.Contains(cookie, "Secure") || !strings.Contains(cookie, "HttpOnly") {
		t.Fatalf("cookie: %q", cookie)
	}

	me := call(t, client, http.MethodGet, ts.URL+"/api/me", nil, nil)
	if me.json["username"] != "bree" || me.json["has_passkey"] != true ||
		me.json["has_password"] != false || me.json["passkeys_available"] != true {
		t.Fatalf("me after setup: %v", me.json)
	}

	// A replay of the consumed setup link is a conflict, both at begin and finish.
	replayBegin := call(t, newClient(t), http.MethodPost, ts.URL+"/api/setup/"+setupToken+"/passkey/begin", nil,
		map[string]string{"Origin": proxyBaseURL})
	if replayBegin.status != http.StatusConflict || replayBegin.json["error"] != "conflict" {
		t.Fatalf("setup begin replay: %d %s", replayBegin.status, replayBegin.body)
	}
	replayFinish := call(t, newClient(t), http.MethodPost, ts.URL+"/api/setup/"+setupToken+"/passkey", finishBody,
		map[string]string{"Origin": proxyBaseURL})
	if replayFinish.status != http.StatusConflict || replayFinish.json["error"] != "conflict" {
		t.Fatalf("setup finish replay: %d %s", replayFinish.status, replayFinish.body)
	}

	// Clear cookies: the only way back in is the discoverable passkey.
	stranger := newClient(t)
	forbidden := call(t, stranger, http.MethodGet, ts.URL+"/api/me/sessions", nil, nil)
	if forbidden.status != http.StatusUnauthorized {
		t.Fatalf("still signed in: %d", forbidden.status)
	}
	var handle string
	if err := db.QueryRow("SELECT user_handle FROM users WHERE username = ?", "bree").Scan(&handle); err != nil {
		t.Fatal(err)
	}
	if handle == "" {
		t.Fatal("no opaque user handle stored")
	}
	authenticator.Options.UserHandle = []byte(handle)
	authenticator.AddCredential(credential)

	loginBegin := beginCeremony(t, stranger, ts.URL+"/api/passkey/begin")
	var request struct {
		RPID             string `json:"rpId"`
		AllowCredentials any    `json:"allowCredentials"`
		UserID           any    `json:"user"`
	}
	if err := json.Unmarshal(loginBegin.Options, &request); err != nil {
		t.Fatal(err)
	}
	if request.RPID != "kellerkind.local" || request.AllowCredentials != nil || request.UserID != nil {
		t.Fatalf("not discoverable: %s", loginBegin.Options)
	}
	assertionOptions, err := virtualwebauthn.ParseAssertionOptions(string(loginBegin.Options))
	if err != nil {
		t.Fatal(err)
	}
	assertion := virtualwebauthn.CreateAssertionResponse(proxyRP(), authenticator, credential, *assertionOptions)

	login := call(t, stranger, http.MethodPost, ts.URL+"/api/passkey", map[string]any{
		"session_id": loginBegin.SessionID, "credential": json.RawMessage(assertion),
	}, map[string]string{"Origin": proxyBaseURL})
	if login.status != http.StatusOK || login.json["authenticated"] != true ||
		login.json["username"] != "bree" || login.json["has_passkey"] != true {
		t.Fatalf("passkey login: %d %s", login.status, login.body)
	}
	if strings.Contains(string(login.body), "totp_required") {
		t.Fatalf("passkey login prompted for TOTP: %s", login.body)
	}
	if cookie := login.header.Get("Set-Cookie"); !strings.Contains(cookie, "__Host-kellerkind_session=") {
		t.Fatalf("login cookie: %q", cookie)
	}

	// The credential was written back with its last-use timestamp.
	var used, raw string
	if err := db.QueryRow("SELECT COALESCE(last_used_at,''), credential FROM webauthn_credentials").Scan(&used, &raw); err != nil {
		t.Fatal(err)
	}
	if used == "" || !strings.Contains(raw, "publicKey") {
		t.Fatalf("credential not written back: used=%q raw=%.80s", used, raw)
	}

	// List and manage passkeys from the authenticated session.
	list := call(t, stranger, http.MethodGet, ts.URL+"/api/me/passkeys", nil, nil)
	keys, ok := list.json["passkeys"].([]any)
	if !ok || len(keys) != 1 {
		t.Fatalf("passkeys: %v", list.json)
	}
	first := keys[0].(map[string]any)
	if first["name"] != "Phone" || first["id"] == nil || first["created_at"] == nil {
		t.Fatalf("passkey shape: %v", first)
	}
	del := call(t, stranger, http.MethodDelete, ts.URL+"/api/me/passkey/"+stringify(first["id"]), nil,
		map[string]string{"Origin": proxyBaseURL})
	if del.status != http.StatusConflict {
		t.Fatalf("last sign-in method deletable: %d %s", del.status, del.body)
	}

	// Add a second key, then remove the first one.
	second := beginCeremony(t, stranger, ts.URL+"/api/me/passkey/begin")
	credential2 := virtualwebauthn.NewCredential(virtualwebauthn.KeyTypeEC2)
	attestationOptions2, err := virtualwebauthn.ParseAttestationOptions(string(second.Options))
	if err != nil {
		t.Fatal(err)
	}
	assertion2 := virtualwebauthn.CreateAttestationResponse(proxyRP(), authenticator, credential2, *attestationOptions2)
	added := call(t, stranger, http.MethodPost, ts.URL+"/api/me/passkey", map[string]any{
		"session_id": second.SessionID, "name": "Laptop", "credential": json.RawMessage(assertion2),
	}, map[string]string{"Origin": proxyBaseURL})
	if added.status != http.StatusOK || added.json["name"] != "Laptop" || added.json["id"] == nil ||
		added.json["created_at"] == nil {
		t.Fatalf("add passkey: %d %s", added.status, added.body)
	}
	del = call(t, stranger, http.MethodDelete, ts.URL+"/api/me/passkey/"+stringify(first["id"]), nil,
		map[string]string{"Origin": proxyBaseURL})
	if del.status != http.StatusNoContent {
		t.Fatalf("delete first passkey: %d %s", del.status, del.body)
	}
	list = call(t, stranger, http.MethodGet, ts.URL+"/api/me/passkeys", nil, nil)
	if keys, ok := list.json["passkeys"].([]any); !ok || len(keys) != 1 {
		t.Fatalf("passkeys after delete: %v", list.json)
	}
}

func stringify(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case float64:
		return strconv.FormatInt(int64(v), 10)
	default:
		return ""
	}
}

// TestTLSProxyOrigin checks the Origin gate and cookie prefix on a non-443
// public port. The cookie itself is asserted in TestPasskeyLifecycle.
func TestTLSProxyOrigin(t *testing.T) {
	ts, _, setupToken := newProxyHarness(t, "admin", "")
	client := newClient(t)
	got := call(t, client, http.MethodPost, ts.URL+"/api/setup/"+setupToken,
		map[string]string{"password": "correct-horse-battery"}, map[string]string{"Origin": proxyBaseURL})
	if got.status != http.StatusOK {
		t.Fatalf("setup: %d %s", got.status, got.body)
	}
	if cookie := got.header.Get("Set-Cookie"); !strings.HasPrefix(cookie, "__Host-") || !strings.Contains(cookie, "Secure") {
		t.Fatalf("cookie: %q", cookie)
	}
	allowed := call(t, client, http.MethodPost, ts.URL+"/api/logout", nil, map[string]string{"Origin": proxyBaseURL})
	if allowed.status != http.StatusOK {
		t.Fatalf("matching origin: %d %s", allowed.status, allowed.body)
	}
	wrong := call(t, client, http.MethodPost, ts.URL+"/api/logout", nil, map[string]string{"Origin": "https://kellerkind.local"})
	if wrong.status != http.StatusForbidden || wrong.json["error"] != "forbidden" {
		t.Fatalf("origin without port accepted: %d %v", wrong.status, wrong.json)
	}
}

// TestPasskeySatisfiesTwoFactorRequirement verifies that a passkey-only
// account with REQUIRE_TWO_FACTOR is not gated after setup.
func TestPasskeySatisfiesTwoFactorRequirement(t *testing.T) {
	ts, _, setupToken := newProxyHarness(t, "bree", "admin")
	client := newClient(t)
	begin := beginCeremony(t, client, ts.URL+"/api/setup/"+setupToken+"/passkey/begin")
	credential := virtualwebauthn.NewCredential(virtualwebauthn.KeyTypeEC2)
	options, err := virtualwebauthn.ParseAttestationOptions(string(begin.Options))
	if err != nil {
		t.Fatal(err)
	}
	attestation := virtualwebauthn.CreateAttestationResponse(proxyRP(), virtualwebauthn.NewAuthenticator(), credential, *options)
	finish := call(t, client, http.MethodPost, ts.URL+"/api/setup/"+setupToken+"/passkey", map[string]any{
		"session_id": begin.SessionID, "credential": json.RawMessage(attestation),
	}, map[string]string{"Origin": proxyBaseURL})
	if finish.status != http.StatusOK || finish.json["two_factor_setup_required"] != false {
		t.Fatalf("setup finish: %d %s", finish.status, finish.body)
	}
	me := call(t, client, http.MethodGet, ts.URL+"/api/me", nil, nil)
	if me.json["two_factor_setup_required"] != false || me.json["has_passkey"] != true {
		t.Fatalf("me: %v", me.json)
	}
	pull := call(t, client, http.MethodGet, ts.URL+"/api/sync/pull?cursor=0", nil, nil)
	if pull.status != http.StatusOK {
		t.Fatalf("gated despite passkey: %d %s", pull.status, pull.body)
	}
}

// TestPasskeyRateLimit proves the unauthenticated passkey routes share the
// login limit: the eleventh begin in a window is refused with a uniform error.
func TestPasskeyRateLimit(t *testing.T) {
	ts, _, _ := newProxyHarness(t, "", "")
	client := newClient(t)
	for i := 1; i <= 11; i++ {
		got := call(t, client, http.MethodPost, ts.URL+"/api/passkey/begin", nil, nil)
		if i <= 10 {
			if got.status != http.StatusOK {
				t.Fatalf("begin %d: %d %s", i, got.status, got.body)
			}
			continue
		}
		if got.status != http.StatusTooManyRequests || got.json["error"] != "rate_limited" {
			t.Fatalf("begin 11: %d %s", got.status, got.body)
		}
	}
}

// TestPasskeysUnavailableWithIPHost covers caveat C-01: an IP BASE_URL must
// not stop the server; it disables passkeys with a documented API error.
func TestPasskeysUnavailableWithIPHost(t *testing.T) {
	base := "http://127.0.0.1:8093"
	ts, _, token := newBaseURLHarness(t, base, "admin", "")
	client := newClient(t)
	health := call(t, client, http.MethodGet, ts.URL+"/api/health", nil, nil)
	if health.status != http.StatusOK || health.json["passkeys_available"] != false {
		t.Fatalf("health: %d %v", health.status, health.json)
	}
	admin := hAdminAt(t, client, ts.URL, token)
	me := call(t, admin, http.MethodGet, ts.URL+"/api/me", nil, nil)
	if me.json["passkeys_available"] != false || me.json["has_password"] != true {
		t.Fatalf("me: %v", me.json)
	}
	for _, tc := range []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, "/api/setup/" + token + "/passkey/begin", nil},
		{http.MethodPost, "/api/setup/" + token + "/passkey", map[string]any{}},
		{http.MethodPost, "/api/passkey/begin", nil},
		{http.MethodPost, "/api/passkey", map[string]any{}},
		{http.MethodPost, "/api/me/passkey/begin", nil},
		{http.MethodPost, "/api/me/passkey", map[string]any{}},
		{http.MethodGet, "/api/me/passkeys", nil},
		{http.MethodDelete, "/api/me/passkey/1", nil},
	} {
		got := call(t, admin, tc.method, ts.URL+tc.path, tc.body, nil)
		if got.status != http.StatusConflict || got.json["error"] != "invalid" ||
			!strings.Contains(got.json["message"].(string), "Passkeys need a host name") {
			t.Fatalf("%s %s: %d %v", tc.method, tc.path, got.status, got.json)
		}
	}
	// Password auth and TOTP still work on an IP host.
	login := call(t, newClient(t), http.MethodPost, ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "correct-horse-battery",
	}, nil)
	if login.status != http.StatusOK || login.json["passkeys_available"] != false {
		t.Fatalf("login: %d %v", login.status, login.json)
	}
}

func hAdminAt(t *testing.T, client *http.Client, base, token string) *http.Client {
	t.Helper()
	got := call(t, client, http.MethodPost, base+"/api/setup/"+token,
		map[string]string{"password": "correct-horse-battery"}, nil)
	if got.status != http.StatusOK {
		t.Fatalf("setup: %d %s", got.status, got.body)
	}
	return client
}

// TestLocalhostStillEnablesPasskeys keeps localhost allowed after the IP guard.
func TestLocalhostStillEnablesPasskeys(t *testing.T) {
	ts, _, _ := newBaseURLHarness(t, "http://localhost:8765", "", "")
	health := call(t, newClient(t), http.MethodGet, ts.URL+"/api/health", nil, nil)
	if health.json["passkeys_available"] != true {
		t.Fatalf("localhost disabled: %v", health.json)
	}
}
