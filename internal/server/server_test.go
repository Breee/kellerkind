package server_test

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/oklog/ulid/v2"
	"github.com/pquerna/otp/totp"

	"github.com/Breee/kellerkind/internal/configuration"
	"github.com/Breee/kellerkind/internal/database"
	"github.com/Breee/kellerkind/internal/server"
)

type harness struct {
	cfg        configuration.Config
	db         *sql.DB
	s          *server.Server
	ts         *httptest.Server
	setupToken string
}

func newHarness(t *testing.T, bootstrap, require2FA string) *harness {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("SESSION_SECRET", "0123456789abcdef")
	t.Setenv("DATA_KEY", strings.Repeat("d", 64))
	t.Setenv("BASE_URL", "http://example.test")
	t.Setenv("DATA_DIR", dir)
	t.Setenv("LISTEN", ":0")
	t.Setenv("DEFAULT_LOCALE", "de")
	t.Setenv("BOOTSTRAP_ADMIN", bootstrap)
	t.Setenv("REQUIRE_TWO_FACTOR", require2FA)
	t.Setenv("SESSION_MAX_AGE", "")
	t.Setenv("SESSION_IDLE_TIMEOUT", "")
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
	h := &harness{cfg: cfg, db: db, s: s, ts: ts}
	if u, err := url.Parse(s.SetupURL); err == nil {
		h.setupToken = strings.TrimPrefix(u.Path, "/setup/")
	}
	return h
}

func newClient(t *testing.T) *http.Client {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return &http.Client{Jar: jar, Timeout: 15 * time.Second}
}

type response struct {
	status int
	body   []byte
	json   map[string]any
	header http.Header
}

func call(t *testing.T, client *http.Client, method, path string, body any, headers map[string]string) response {
	t.Helper()
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, path, reader)
	if err != nil {
		t.Fatal(err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if headers == nil {
		headers = map[string]string{}
	}
	if _, ok := headers["X-Kellerkind-Client"]; !ok {
		headers["X-Kellerkind-Client"] = "v1.0.0"
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	result := response{status: resp.StatusCode, body: data, header: resp.Header}
	if len(data) > 0 && strings.Contains(resp.Header.Get("Content-Type"), "json") {
		if err := json.Unmarshal(data, &result.json); err != nil {
			t.Fatalf("invalid JSON: %s: %v", data, err)
		}
	}
	return result
}

func (h *harness) redeem(t *testing.T, token, password string) *http.Client {
	t.Helper()
	client := newClient(t)
	got := call(t, client, http.MethodPost, h.ts.URL+"/api/setup/"+token, map[string]string{"password": password}, nil)
	if got.status != http.StatusOK {
		t.Fatalf("setup redeem: %d %s", got.status, got.body)
	}
	return client
}

func (h *harness) admin(t *testing.T) *http.Client {
	t.Helper()
	return h.redeem(t, h.setupToken, "correct-horse-battery")
}

func newID() string { return ulid.Make().String() }

func stamp(offset time.Duration) string {
	return time.Now().UTC().Add(offset).Format(time.RFC3339)
}

func mutation(seq int64, entity, id, op, occurred string, payload map[string]any) map[string]any {
	return map[string]any{
		"client_seq": seq, "entity": entity, "entity_id": id, "op": op,
		"payload": payload, "occurred_at": occurred, "actor_id": newID(),
	}
}

func TestHealthAndSPA(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := newClient(t)
	got := call(t, client, http.MethodGet, h.ts.URL+"/api/health", nil, nil)
	if got.status != 200 || got.json["ok"] != true || got.json["version"] != "dev" {
		t.Fatalf("health: %d %v", got.status, got.json)
	}
	for _, path := range []string{"/", "/b/0123456789", "/boxes/anything"} {
		resp, err := client.Get(h.ts.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != 200 || !strings.Contains(string(body), "Kellerkind") {
			t.Fatalf("SPA %s: %d %q", path, resp.StatusCode, body)
		}
	}
	for _, path := range []string{"/manifest.webmanifest", "/sw.js"} {
		resp, err := client.Get(h.ts.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != 200 || resp.Header.Get("Cache-Control") != "no-cache" {
			t.Fatalf("%s cache: %d %q", path, resp.StatusCode, resp.Header.Get("Cache-Control"))
		}
		if path == "/manifest.webmanifest" && !strings.Contains(string(body), "<html") && !strings.Contains(string(body), `"start_url":"/scan"`) {
			t.Fatalf("manifest is not the built one: %q", body)
		}
	}
	got = call(t, client, http.MethodGet, h.ts.URL+"/api/nope", nil, nil)
	if got.status != 404 || got.json["error"] != "not_found" {
		t.Fatalf("api 404: %d %v", got.status, got.json)
	}
}

func TestSetupFlow(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := newClient(t)
	path := h.ts.URL + "/api/setup/" + h.setupToken
	got := call(t, client, http.MethodGet, path, nil, nil)
	if got.status != 200 || got.json["username"] != "admin" || got.json["display_name"] != "admin" ||
		got.json["valid"] != true || got.json["locale"] != "de" {
		t.Fatalf("setup info: %d %v", got.status, got.json)
	}
	got = call(t, client, http.MethodPost, path, map[string]string{"password": "short"}, nil)
	if got.status != 400 || got.json["error"] != "invalid" {
		t.Fatalf("short password: %d %v", got.status, got.json)
	}
	got = call(t, client, http.MethodPost, path, map[string]string{"password": "correct-horse-battery"}, nil)
	if got.status != 200 || got.json["signed_in"] != true {
		t.Fatalf("redeem: %d %v", got.status, got.json)
	}
	got = call(t, newClient(t), http.MethodGet, path, nil, nil)
	if got.status != 404 {
		t.Fatalf("reused link: %d %v", got.status, got.json)
	}
}

func TestSetupLinkReplacement(t *testing.T) {
	h := newHarness(t, "admin", "")
	admin := h.admin(t)
	created := call(t, admin, http.MethodPost, h.ts.URL+"/api/users", map[string]any{
		"username": "alice", "display_name": "Alice", "role": "member",
	}, nil)
	if created.status != 201 || created.json["setup_url"] == "" {
		t.Fatalf("create: %d %v", created.status, created.json)
	}
	oldURL := created.json["setup_url"].(string)
	userID := created.json["id"].(string)
	newLink := call(t, admin, http.MethodPost, h.ts.URL+"/api/users/"+userID+"/setup-link", map[string]any{}, nil)
	if newLink.status != 200 || newLink.json["setup_url"] == oldURL {
		t.Fatalf("new link: %d %v", newLink.status, newLink.json)
	}
	oldPath := h.ts.URL + "/api" + strings.TrimPrefix(oldURL, h.cfg.BaseURL)
	newPath := h.ts.URL + "/api" + strings.TrimPrefix(newLink.json["setup_url"].(string), h.cfg.BaseURL)
	if got := call(t, newClient(t), http.MethodGet, oldPath, nil, nil); got.status != 404 {
		t.Fatalf("old link alive: %d", got.status)
	}
	if got := call(t, newClient(t), http.MethodGet, newPath, nil, nil); got.status != 200 {
		t.Fatalf("new link dead: %d", got.status)
	}
}

func TestSetupExpiry(t *testing.T) {
	h := newHarness(t, "admin", "")
	if _, err := h.db.ExecContext(context.Background(),
		"UPDATE setup_tokens SET expires_at = ?", stamp(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	got := call(t, newClient(t), http.MethodGet, h.ts.URL+"/api/setup/"+h.setupToken, nil, nil)
	if got.status != 404 || got.json["error"] != "not_found" {
		t.Fatalf("expired link: %d %v", got.status, got.json)
	}
}

func TestLoginUniformErrors(t *testing.T) {
	h := newHarness(t, "admin", "")
	h.admin(t)
	cases := []string{"unknown-user", "admin"}
	for _, username := range cases {
		got := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/login", map[string]string{
			"username": username, "password": "definitely-wrong",
		}, nil)
		if got.status != 401 || got.json["error"] != "unauthorized" || got.json["message"] != "Invalid credentials" {
			t.Fatalf("%s: %d %v", username, got.status, got.json)
		}
	}
}

func TestLoginLockout(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := newClient(t)
	for i := 0; i < 10; i++ {
		got := call(t, client, http.MethodPost, h.ts.URL+"/api/login", map[string]string{
			"username": "nobody", "password": "wrong-password",
		}, nil)
		if got.status != 401 {
			t.Fatalf("failure %d: %d %v", i, got.status, got.json)
		}
	}
	got := call(t, client, http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "nobody", "password": "wrong-password",
	}, nil)
	if got.status != 429 || got.json["error"] != "rate_limited" {
		t.Fatalf("not locked: %d %v", got.status, got.json)
	}
}

func TestLoginAndMe(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := h.admin(t)
	got := call(t, client, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if got.status != 200 || got.json["authenticated"] != true || got.json["username"] != "admin" ||
		got.json["role"] != "admin" || got.json["locale"] != "de" || got.json["has_totp"] != false ||
		got.json["has_passkey"] != false || got.json["has_password"] != true ||
		got.json["passkeys_available"] != true || got.json["two_factor_setup_required"] != false {
		t.Fatalf("me: %d %v", got.status, got.json)
	}
	if _, ok := got.json["permissions"]; !ok {
		t.Fatal("permissions missing")
	}
	got = call(t, client, http.MethodPost, h.ts.URL+"/api/logout", map[string]any{}, nil)
	if got.status != 200 {
		t.Fatalf("logout: %d %v", got.status, got.json)
	}
	got = call(t, client, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if got.json["authenticated"] != false {
		t.Fatalf("still signed in: %v", got.json)
	}
}

func TestSessionsAndPasswordChange(t *testing.T) {
	h := newHarness(t, "admin", "")
	first := h.admin(t)
	login := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "correct-horse-battery",
	}, nil)
	if login.status != 200 {
		t.Fatalf("login: %d %v", login.status, login.json)
	}
	second := newClient(t)
	// Copy the login cookie into a second client by signing in again.
	login = call(t, second, http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "correct-horse-battery",
	}, nil)
	if login.status != 200 {
		t.Fatalf("second login: %d %v", login.status, login.json)
	}
	listed := call(t, first, http.MethodGet, h.ts.URL+"/api/me/sessions", nil, nil)
	if listed.status != 200 || len(listed.json["sessions"].([]any)) != 3 {
		t.Fatalf("sessions: %d %v", listed.status, listed.json)
	}
	changed := call(t, first, http.MethodPut, h.ts.URL+"/api/me/password", map[string]string{
		"current_password": "correct-horse-battery", "new_password": "a-new-password-123",
	}, nil)
	if changed.status != 204 {
		t.Fatalf("password change: %d %v", changed.status, changed.json)
	}
	after := call(t, second, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if after.json["authenticated"] != false {
		t.Fatal("other session survived password change")
	}
	got := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "a-new-password-123",
	}, nil)
	if got.status != 200 {
		t.Fatalf("new password login: %d %v", got.status, got.json)
	}
}

func TestRevokeSession(t *testing.T) {
	h := newHarness(t, "admin", "")
	first := h.admin(t)
	second := newClient(t)
	call(t, second, http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "correct-horse-battery",
	}, nil)
	list := call(t, first, http.MethodGet, h.ts.URL+"/api/me/sessions", nil, nil)
	sessions := list.json["sessions"].([]any)
	var victim string
	for _, raw := range sessions {
		session := raw.(map[string]any)
		if session["current"] == false {
			victim = session["id"].(string)
		}
	}
	if victim == "" {
		t.Fatal("no other session found")
	}
	got := call(t, first, http.MethodDelete, h.ts.URL+"/api/me/sessions/"+victim, nil, nil)
	if got.status != 204 {
		t.Fatalf("revoke: %d", got.status)
	}
	after := call(t, second, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if after.json["authenticated"] != false {
		t.Fatal("revoked session still works")
	}
}

func TestLocale(t *testing.T) {
	h := newHarness(t, "admin", "")
	admin := h.admin(t)
	got := call(t, admin, http.MethodPut, h.ts.URL+"/api/me/locale", map[string]string{"locale": "en"}, nil)
	if got.status != 204 {
		t.Fatalf("locale: %d %v", got.status, got.json)
	}
	me := call(t, admin, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if me.json["locale"] != "en" {
		t.Fatalf("locale not saved: %v", me.json)
	}
	got = call(t, admin, http.MethodPut, h.ts.URL+"/api/me/locale", map[string]string{"locale": "fr"}, nil)
	if got.status != 400 {
		t.Fatalf("bad locale: %d", got.status)
	}
}

func TestOriginCheck(t *testing.T) {
	h := newHarness(t, "admin", "")
	h.admin(t)
	body := map[string]string{"username": "admin", "password": "correct-horse-battery"}
	blocked := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/login", body,
		map[string]string{"Origin": "https://evil.example"})
	if blocked.status != 403 || blocked.json["error"] != "forbidden" {
		t.Fatalf("foreign origin: %d %v", blocked.status, blocked.json)
	}
	allowed := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/login", body,
		map[string]string{"Origin": "http://example.test"})
	if allowed.status != 200 {
		t.Fatalf("correct origin: %d %v", allowed.status, allowed.json)
	}
	read := call(t, newClient(t), http.MethodGet, h.ts.URL+"/api/health", nil,
		map[string]string{"Origin": "https://evil.example"})
	if read.status != 200 {
		t.Fatalf("GET must not be checked: %d", read.status)
	}
}

func TestLastAdminRules(t *testing.T) {
	h := newHarness(t, "admin", "")
	admin := h.admin(t)
	me := call(t, admin, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	id := me.json["id"].(string)
	root := h.ts.URL + "/api/users/" + id
	if got := call(t, admin, http.MethodDelete, root, nil, nil); got.status != 409 || got.json["error"] != "conflict" {
		t.Fatalf("delete last admin: %d %v", got.status, got.json)
	}
	if got := call(t, admin, http.MethodPut, root+"/active", map[string]bool{"active": false}, nil); got.status != 409 || got.json["error"] != "conflict" {
		t.Fatalf("deactivate last admin: %d %v", got.status, got.json)
	}
	if got := call(t, admin, http.MethodPut, root+"/role", map[string]string{"role": "member"}, nil); got.status != 409 || got.json["error"] != "conflict" {
		t.Fatalf("demote last admin: %d %v", got.status, got.json)
	}
	created := call(t, admin, http.MethodPost, h.ts.URL+"/api/users", map[string]any{
		"username": "secondadmin", "role": "admin",
	}, nil)
	if created.status != 201 {
		t.Fatalf("second admin: %d %v", created.status, created.json)
	}
	if got := call(t, admin, http.MethodPut, root+"/role", map[string]string{"role": "member"}, nil); got.status != 204 {
		t.Fatalf("demote with second admin: %d %v", got.status, got.json)
	}
}

func TestMemberPermissions(t *testing.T) {
	h := newHarness(t, "admin", "")
	admin := h.admin(t)
	created := call(t, admin, http.MethodPost, h.ts.URL+"/api/users", map[string]any{
		"username": "alice", "display_name": "Alice", "role": "member",
	}, nil)
	if created.status != 201 {
		t.Fatalf("create member: %d %v", created.status, created.json)
	}
	memberToken := strings.TrimPrefix(created.json["setup_url"].(string), h.cfg.BaseURL+"/setup/")
	member := h.redeem(t, memberToken, "member-password-123")
	for _, tc := range []struct {
		method, path string
		body         any
		want         int
	}{
		{http.MethodGet, "/api/users", nil, 403},
		{http.MethodPost, "/api/users", map[string]string{"username": "x", "role": "member"}, 403},
		{http.MethodPut, "/api/instance", map[string]string{"household_name": "X"}, 403},
		{http.MethodGet, "/api/instance", nil, 200},
		{http.MethodPost, "/api/codes/batch", map[string]int{"count": 1}, 201},
		{http.MethodGet, "/api/sync/pull?cursor=0", nil, 200},
	} {
		got := call(t, member, tc.method, h.ts.URL+tc.path, tc.body, nil)
		if got.status != tc.want {
			t.Fatalf("%s %s: %d want %d: %s", tc.method, tc.path, got.status, tc.want, got.body)
		}
	}
	got := call(t, admin, http.MethodPut, h.ts.URL+"/api/instance", map[string]string{
		"household_name": "Unser Keller", "default_locale": "en",
	}, nil)
	if got.status != 200 || got.json["household_name"] != "Unser Keller" {
		t.Fatalf("instance update: %d %v", got.status, got.json)
	}
}

func TestTotpEnrollAndLogin(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := h.admin(t)
	begin := call(t, client, http.MethodPost, h.ts.URL+"/api/me/totp", map[string]any{}, nil)
	if begin.status != 200 || begin.json["secret"] == "" {
		t.Fatalf("totp begin: %d %v", begin.status, begin.json)
	}
	secret := begin.json["secret"].(string)
	code, err := totp.GenerateCode(secret, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	confirm := call(t, client, http.MethodPost, h.ts.URL+"/api/me/totp/confirm", map[string]string{"code": code}, nil)
	if confirm.status != 200 || len(confirm.json["recovery_codes"].([]any)) != 8 {
		t.Fatalf("confirm: %d %v", confirm.status, confirm.json)
	}
	me := call(t, client, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if me.json["has_totp"] != true {
		t.Fatalf("has_totp: %v", me.json)
	}
	call(t, client, http.MethodPost, h.ts.URL+"/api/logout", map[string]any{}, nil)
	login := newClient(t)
	first := call(t, login, http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "correct-horse-battery",
	}, nil)
	if first.status != 401 || first.json["error"] != "totp_required" {
		t.Fatalf("totp gate: %d %v", first.status, first.json)
	}
	code, _ = totp.GenerateCode(secret, time.Now())
	second := call(t, login, http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "correct-horse-battery", "totp": code,
	}, nil)
	if second.status != 200 || second.json["has_totp"] != true {
		t.Fatalf("totp login: %d %v", second.status, second.json)
	}
}

func TestRequireTwoFactorGate(t *testing.T) {
	h := newHarness(t, "admin", "admin")
	client := h.admin(t)
	// Password alone is not enough: TOTP is the only second step, and it is
	// not configured yet. The passkey route is a separate full login.
	passwordOnly := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "correct-horse-battery",
	}, nil)
	if passwordOnly.status != http.StatusUnauthorized || passwordOnly.json["error"] != "totp_required" {
		t.Fatalf("password bypassed required second factor: %d %v", passwordOnly.status, passwordOnly.json)
	}
	me := call(t, client, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if me.json["two_factor_setup_required"] != true {
		t.Fatalf("gate flag: %v", me.json)
	}
	blocked := call(t, client, http.MethodGet, h.ts.URL+"/api/sync/pull?cursor=0", nil, nil)
	if blocked.status != 403 || blocked.json["error"] != "two_factor_setup_required" {
		t.Fatalf("gate: %d %v", blocked.status, blocked.json)
	}
	begin := call(t, client, http.MethodPost, h.ts.URL+"/api/me/totp", map[string]any{}, nil)
	code, _ := totp.GenerateCode(begin.json["secret"].(string), time.Now())
	confirm := call(t, client, http.MethodPost, h.ts.URL+"/api/me/totp/confirm", map[string]string{"code": code}, nil)
	if confirm.status != 200 {
		t.Fatalf("confirm: %d %v", confirm.status, confirm.json)
	}
	allowed := call(t, client, http.MethodGet, h.ts.URL+"/api/sync/pull?cursor=0", nil, nil)
	if allowed.status != 200 {
		t.Fatalf("gate after setup: %d %v", allowed.status, allowed.json)
	}
}

func TestVersionCheck(t *testing.T) {
	h := newHarness(t, "admin", "")
	authed := h.admin(t)
	got := call(t, authed, http.MethodGet, h.ts.URL+"/api/sync/pull?cursor=0", nil,
		map[string]string{"X-Kellerkind-Client": "2.0.0"})
	if got.status != 409 || got.json["error"] != "app_version" {
		t.Fatalf("version mismatch: %d %v", got.status, got.json)
	}
	got = call(t, authed, http.MethodGet, h.ts.URL+"/api/sync/pull?cursor=0", nil,
		map[string]string{"X-Kellerkind-Client": "v1.4.2"})
	if got.status != 200 {
		t.Fatalf("matching version: %d %v", got.status, got.json)
	}
}

func TestSyncPushPullAndSnapshot(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := h.admin(t)
	boxID, itemID, clientID := newID(), newID(), newID()
	body := map[string]any{
		"client_id": clientID,
		"mutations": []any{
			mutation(1, "box", boxID, "upsert", stamp(0), map[string]any{"name": "Karton 12", "notes": "hint"}),
			mutation(2, "item", itemID, "upsert", stamp(0), map[string]any{"box_id": boxID, "name": "Hafermilch", "quantity": 2}),
		},
	}
	pushed := call(t, client, http.MethodPost, h.ts.URL+"/api/sync/push", body, nil)
	if pushed.status != 200 || len(pushed.json["applied"].([]any)) != 2 {
		t.Fatalf("push: %d %v", pushed.status, pushed.json)
	}
	again := call(t, client, http.MethodPost, h.ts.URL+"/api/sync/push", body, nil)
	if again.status != 200 {
		t.Fatalf("retry: %d %v", again.status, again.json)
	}
	var logs int
	h.db.QueryRow("SELECT COUNT(*) FROM mutations").Scan(&logs)
	if logs != 2 {
		t.Fatalf("mutations logged %d times", logs)
	}
	pulled := call(t, client, http.MethodGet, h.ts.URL+"/api/sync/pull?cursor=0", nil, nil)
	rows := pulled.json["rows"].([]any)
	if pulled.status != 200 || len(rows) < 3 || pulled.json["more"] != false {
		t.Fatalf("pull: %d %+v", pulled.status, pulled.json)
	}
	var box map[string]any
	for _, raw := range rows {
		row := raw.(map[string]any)
		if row["id"] == boxID {
			box = row
		}
	}
	if box == nil || box["entity"] != "box" || box["name"] != "Karton 12" || box["notes"] != "hint" ||
		box["updated_at"] == nil || box["updated_by"] == nil || box["server_seq"] == nil || box["deleted_at"] != nil {
		t.Fatalf("box row: %+v", box)
	}
	snapshot := call(t, client, http.MethodGet, h.ts.URL+"/api/sync/snapshot", nil, nil)
	if snapshot.status != 200 || len(snapshot.json["rows"].([]any)) != len(rows) || snapshot.json["read_through"] == nil {
		t.Fatalf("snapshot: %d %v", snapshot.status, snapshot.json)
	}
	legacy := call(t, client, http.MethodGet, h.ts.URL+"/api/sync/snapshot?cursor=0", nil, nil)
	if legacy.status != 200 || len(legacy.json["rows"].([]any)) != len(rows) || legacy.json["more"] != false || legacy.json["read_through"] != nil {
		t.Fatalf("legacy snapshot: %d %v", legacy.status, legacy.json)
	}
	if legacy.json["cursor"] != snapshot.json["read_through"] {
		t.Fatalf("snapshot boundaries differ: legacy %v new %v", legacy.json["cursor"], snapshot.json["read_through"])
	}
}

func TestSyncConflictHTTP(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := h.admin(t)
	id := newID()
	call(t, client, http.MethodPost, h.ts.URL+"/api/sync/push", map[string]any{
		"client_id": newID(), "mutations": []any{
			mutation(1, "box", id, "upsert", stamp(0), map[string]any{"name": "Newer"}),
		},
	}, nil)
	got := call(t, client, http.MethodPost, h.ts.URL+"/api/sync/push", map[string]any{
		"client_id": newID(), "mutations": []any{
			mutation(1, "box", id, "upsert", stamp(-time.Hour), map[string]any{"name": "Older"}),
		},
	}, nil)
	conflicts := got.json["conflicts"].([]any)
	if got.status != 200 || len(conflicts) != 1 || conflicts[0].(map[string]any)["reason"] != "lww" {
		t.Fatalf("conflict: %d %v", got.status, got.json)
	}
	if len(got.json["applied"].([]any)) != 0 {
		t.Fatalf("loser reported as applied: %v", got.json)
	}
	pull := call(t, client, http.MethodGet, h.ts.URL+"/api/sync/pull?cursor=0", nil, nil)
	for _, raw := range pull.json["rows"].([]any) {
		row := raw.(map[string]any)
		if row["id"] == id && row["name"] != "Newer" {
			t.Fatalf("loser overwrote row: %+v", row)
		}
	}
}

func TestSyncValidationHTTP(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := h.admin(t)
	got := call(t, client, http.MethodPost, h.ts.URL+"/api/sync/push", map[string]any{
		"client_id": newID(), "mutations": []any{
			mutation(1, "code", newID(), "upsert", stamp(0), map[string]any{"code": "B!"}),
		},
	}, nil)
	conflicts := got.json["conflicts"].([]any)
	if got.status != 200 || len(conflicts) != 1 || conflicts[0].(map[string]any)["reason"] != "invalid" {
		t.Fatalf("invalid code: %d %v", got.status, got.json)
	}
	got = call(t, client, http.MethodPost, h.ts.URL+"/api/sync/push", map[string]any{
		"client_id": newID(), "mutations": []any{},
	}, nil)
	if got.status != 400 || got.json["error"] != "invalid" {
		t.Fatalf("empty batch: %d %v", got.status, got.json)
	}
}

func TestCodesBatchHTTP(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := h.admin(t)
	got := call(t, client, http.MethodPost, h.ts.URL+"/api/codes/batch", map[string]int{"count": 3}, nil)
	if got.status != 201 || len(got.json["codes"].([]any)) != 3 {
		t.Fatalf("batch: %d %v", got.status, got.json)
	}
	for _, raw := range got.json["codes"].([]any) {
		code := raw.(string)
		if strings.Count(code, "-") != 2 {
			t.Fatalf("bad code %q", code)
		}
	}
	for _, count := range []int{0, 105} {
		bad := call(t, client, http.MethodPost, h.ts.URL+"/api/codes/batch", map[string]int{"count": count}, nil)
		if bad.status != 400 {
			t.Fatalf("count %d: %d", count, bad.status)
		}
	}
}

func TestPhotosAuthenticated(t *testing.T) {
	h := newHarness(t, "admin", "")
	path := h.ts.URL + "/api/photos/" + strings.Repeat("f", 64)
	put := call(t, newClient(t), http.MethodPut, path, "not-a-jpeg", nil)
	if put.status != 401 {
		t.Fatalf("unauthenticated upload: %d", put.status)
	}
	client := h.admin(t)
	got := call(t, client, http.MethodPut, path, "not-a-jpeg", nil)
	if got.status != 400 || got.json["error"] != "invalid" {
		t.Fatalf("bad upload: %d %v", got.status, got.json)
	}
	got = call(t, client, http.MethodGet, h.ts.URL+"/api/photos/"+strings.Repeat("0", 64), nil, nil)
	if got.status != 404 {
		t.Fatalf("missing photo: %d", got.status)
	}
}

func TestCookieNameOnHttp(t *testing.T) {
	h := newHarness(t, "admin", "")
	raw, _ := json.Marshal(map[string]string{"password": "correct-horse-battery"})
	resp, err := http.Post(h.ts.URL+"/api/setup/"+h.setupToken, "application/json", bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	cookies := resp.Header.Values("Set-Cookie")
	resp.Body.Close()
	if len(cookies) != 1 || !strings.Contains(cookies[0], "kellerkind_session=") ||
		!strings.Contains(cookies[0], "HttpOnly") || !strings.Contains(cookies[0], "SameSite=Lax") ||
		strings.Contains(cookies[0], "Secure") {
		t.Fatalf("cookie: %v", cookies)
	}
}

func TestBackupCreatesFile(t *testing.T) {
	h := newHarness(t, "admin", "")
	if h.cfg.DatabasePath != filepath.Join(h.cfg.DataDir, "kellerkind.db") {
		t.Fatalf("unexpected database path: %q", h.cfg.DatabasePath)
	}
	target := filepath.Join(t.TempDir(), "backup.sqlite")
	if err := database.Backup(context.Background(), h.db, target); err != nil {
		t.Fatal(err)
	}
	if info, err := filepath.Abs(target); err != nil || info == "" {
		t.Fatalf("backup path: %q %v", info, err)
	}
}

func TestSecureCookieOnHTTPSConfig(t *testing.T) {
	h := newHarness(t, "admin", "")
	admin := h.admin(t)
	created := call(t, admin, http.MethodPost, h.ts.URL+"/api/users", map[string]any{
		"username": "secureuser", "role": "member",
	}, nil)
	if created.status != 201 {
		t.Fatalf("create: %d %v", created.status, created.json)
	}
	token := strings.TrimPrefix(created.json["setup_url"].(string), h.cfg.BaseURL+"/setup/")

	cfg := h.cfg
	cfg.BaseURL = "https://example.test"
	s, err := server.New(cfg, h.db)
	if err != nil {
		t.Fatal(err)
	}
	secureServer := httptest.NewServer(s.Handler())
	defer secureServer.Close()
	raw, _ := json.Marshal(map[string]string{"password": "correct-horse-battery"})
	resp, err := http.Post(secureServer.URL+"/api/setup/"+token, "application/json", bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	cookies := resp.Header.Values("Set-Cookie")
	resp.Body.Close()
	if len(cookies) != 1 || !strings.Contains(cookies[0], "__Host-kellerkind_session=") ||
		!strings.Contains(cookies[0], "Secure") || !strings.Contains(cookies[0], "HttpOnly") {
		t.Fatalf("secure cookie: %v", cookies)
	}
}

func TestSessionIdleAndMaxExpiryHTTP(t *testing.T) {
	h := newHarness(t, "admin", "")
	client := h.admin(t)
	base := time.Now().UTC()
	h.s.Auth.Sessions().SetClock(func() time.Time { return base.Add(31 * 24 * time.Hour) })
	idle := call(t, client, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if idle.json["authenticated"] != false {
		t.Fatalf("idle session still live: %v", idle.json)
	}
	h.s.Auth.Sessions().SetClock(func() time.Time { return base })
	if got := call(t, h.admin2Client(t, base), http.MethodGet, h.ts.URL+"/api/me", nil, nil); got.status != 200 {
		t.Fatalf("clock reset: %d", got.status)
	}
}

func (h *harness) admin2Client(t *testing.T, base time.Time) *http.Client {
	t.Helper()
	h.s.Auth.Sessions().SetClock(func() time.Time { return base })
	client := newClient(t)
	login := call(t, client, http.MethodPost, h.ts.URL+"/api/login", map[string]string{
		"username": "admin", "password": "correct-horse-battery",
	}, nil)
	if login.status != 200 {
		t.Fatalf("login: %d %v", login.status, login.json)
	}
	h.s.Auth.Sessions().SetClock(func() time.Time { return base.Add(91 * 24 * time.Hour) })
	maxAge := call(t, client, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if maxAge.json["authenticated"] != false {
		t.Fatalf("max-age session still live: %v", maxAge.json)
	}
	return client
}

func TestSyncHeaderRequired(t *testing.T) {
	h := newHarness(t, "admin", "")
	authed := h.admin(t)
	missing := call(t, authed, http.MethodGet, h.ts.URL+"/api/sync/pull?cursor=0", nil,
		map[string]string{"X-Kellerkind-Client": ""})
	if missing.status != http.StatusConflict || missing.json["error"] != "app_version" {
		t.Fatalf("missing sync header: %d %v", missing.status, missing.json)
	}
	for _, path := range []string{"/api/me", "/api/instance", "/api/users"} {
		got := call(t, authed, http.MethodGet, h.ts.URL+path, nil,
			map[string]string{"X-Kellerkind-Client": ""})
		if got.status != http.StatusOK {
			t.Fatalf("%s must not require sync header: %d %v", path, got.status, got.json)
		}
	}
	anon := newClient(t)
	health := call(t, anon, http.MethodGet, h.ts.URL+"/api/health", nil, nil)
	if health.status != http.StatusOK {
		t.Fatalf("health: %d %v", health.status, health.json)
	}
}

func TestSetupRedeemReportsTwoFactorSetup(t *testing.T) {
	h := newHarness(t, "admin", "admin")
	client := newClient(t)
	got := call(t, client, http.MethodPost, h.ts.URL+"/api/setup/"+h.setupToken,
		map[string]string{"password": "correct-horse-battery"}, nil)
	if got.status != http.StatusOK || got.json["signed_in"] != true ||
		got.json["two_factor_setup_required"] != true {
		t.Fatalf("setup redeem: %d %v", got.status, got.json)
	}
	me := call(t, client, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if me.json["two_factor_setup_required"] != true {
		t.Fatalf("me flag: %v", me.json)
	}
	blocked := call(t, client, http.MethodGet, h.ts.URL+"/api/sync/pull?cursor=0", nil, nil)
	if blocked.status != http.StatusForbidden || blocked.json["error"] != "two_factor_setup_required" {
		t.Fatalf("gate: %d %v", blocked.status, blocked.json)
	}
}

func TestInstanceUpdateIncludesSyncCut(t *testing.T) {
	h := newHarness(t, "admin", "")
	admin := h.admin(t)
	before := call(t, admin, http.MethodGet, h.ts.URL+"/api/instance", nil, nil)
	updated := call(t, admin, http.MethodPut, h.ts.URL+"/api/instance",
		map[string]string{"household_name": "Unser Keller"}, nil)
	if updated.status != http.StatusOK || updated.json["household_name"] != "Unser Keller" ||
		updated.json["sync_cut"] != before.json["sync_cut"] {
		t.Fatalf("PUT shape: before %v after %d %v", before.json, updated.status, updated.json)
	}
	bad := call(t, admin, http.MethodPut, h.ts.URL+"/api/instance",
		map[string]any{"sync_cut": 99}, nil)
	if bad.status != http.StatusBadRequest || bad.json["error"] != "invalid" {
		t.Fatalf("sync_cut accepted from client: %d %v", bad.status, bad.json)
	}
}

func TestForgedActorNotStoredOverHTTP(t *testing.T) {
	h := newHarness(t, "admin", "")
	admin := h.admin(t)
	me := call(t, admin, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	actor := me.json["id"].(string)
	id := newID()
	forged := newID()
	got := call(t, admin, http.MethodPost, h.ts.URL+"/api/sync/push", map[string]any{
		"client_id": newID(),
		"mutations": []any{map[string]any{
			"client_seq": 1, "entity": "box", "entity_id": id, "op": "upsert",
			"payload": map[string]any{"name": "Box"}, "occurred_at": stamp(0), "actor_id": forged,
		}},
	}, nil)
	if got.status != http.StatusOK || len(got.json["applied"].([]any)) != 1 {
		t.Fatalf("push: %d %v", got.status, got.json)
	}
	var rowActor, logActor string
	h.db.QueryRow("SELECT updated_by FROM boxes WHERE id = ?", id).Scan(&rowActor)
	h.db.QueryRow("SELECT actor_id FROM mutations LIMIT 1").Scan(&logActor)
	if rowActor != actor || logActor != actor {
		t.Fatalf("forged actor stored: row=%q log=%q want=%q", rowActor, logActor, actor)
	}
}
