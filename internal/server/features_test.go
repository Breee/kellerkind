package server_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestHealthLocaleAndAccountLocaleFlow(t *testing.T) {
	h := newHarness(t, "admin", "")
	anon := newClient(t)
	health := call(t, anon, http.MethodGet, h.ts.URL+"/api/health", nil, nil)
	if health.status != http.StatusOK || health.json["default_locale"] != "de" {
		t.Fatalf("health: %d %v", health.status, health.json)
	}
	admin := h.admin(t)
	me := call(t, admin, http.MethodGet, h.ts.URL+"/api/me", nil, nil)
	if me.json["locale"] != "de" {
		t.Fatalf("locale not adopted at login: %v", me.json)
	}
	// A device change wins and is pushed to the account.
	changed := call(t, admin, http.MethodPut, h.ts.URL+"/api/me/locale", map[string]string{"locale": "en"}, nil)
	if changed.status != http.StatusNoContent {
		t.Fatalf("set locale: %d %v", changed.status, changed.json)
	}
	fresh := newClient(t)
	login := call(t, fresh, http.MethodPost, h.ts.URL+"/api/login",
		map[string]string{"username": "admin", "password": "correct-horse-battery"}, nil)
	if login.status != http.StatusOK || login.json["locale"] != "en" {
		t.Fatalf("account locale: %d %v", login.status, login.json)
	}
	// The instance default is admin-controlled and shown to a logged-out client.
	updated := call(t, admin, http.MethodPut, h.ts.URL+"/api/instance", map[string]string{"default_locale": "en"}, nil)
	if updated.status != http.StatusOK {
		t.Fatalf("instance: %d %v", updated.status, updated.json)
	}
	health = call(t, anon, http.MethodGet, h.ts.URL+"/api/health", nil, nil)
	if health.json["default_locale"] != "en" {
		t.Fatalf("health locale: %v", health.json)
	}
}

func TestBarcodeLookupRoute(t *testing.T) {
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		switch {
		case strings.HasSuffix(r.URL.Path, "/3017620422003.json"):
			_, _ = w.Write([]byte(`{"status":"success","result":{"id":"product_found"},"product":{"product_name":"Oat milk","brands":"Barista","quantity":"1 l"}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"status":"failure","result":{"id":"product_not_found"}}`))
		}
	}))
	defer upstream.Close()
	t.Setenv("OFF_BASE_URL", upstream.URL)
	h := newHarness(t, "admin", "")

	anon := newClient(t)
	unauth := call(t, anon, http.MethodGet, h.ts.URL+"/api/lookup/barcode/3017620422003", nil, nil)
	if unauth.status != http.StatusUnauthorized {
		t.Fatalf("anonymous lookup: %d", unauth.status)
	}
	admin := h.admin(t)
	url := h.ts.URL + "/api/lookup/barcode/"
	for i := 0; i < 2; i++ {
		got := call(t, admin, http.MethodGet, url+"3017620422003", nil, nil)
		if got.status != http.StatusOK || got.json["product_name"] != "Oat milk" ||
			got.json["brand"] != "Barista" || got.json["quantity"] != "1 l" ||
			got.json["barcode"] != "3017620422003" {
			t.Fatalf("lookup: %d %v", got.status, got.json)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("cache miss on second lookup: %d calls", calls.Load())
	}
	bad := call(t, admin, http.MethodGet, url+"ABC", nil, nil)
	if bad.status != http.StatusBadRequest || bad.json["error"] != "invalid" {
		t.Fatalf("invalid code: %d %v", bad.status, bad.json)
	}
	missing := call(t, admin, http.MethodGet, url+"4006040197219", nil, nil)
	if missing.status != http.StatusNotFound || missing.json["error"] != "not_found" {
		t.Fatalf("unknown code: %d %v", missing.status, missing.json)
	}
}
