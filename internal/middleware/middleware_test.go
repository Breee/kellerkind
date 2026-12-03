package middleware

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

func TestClientIP(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.RemoteAddr = "192.0.2.1:1234"
	req.Header.Set("X-Forwarded-For", "203.0.113.7, 198.51.100.2")
	if got := ClientIP(req, false); got != "192.0.2.1" {
		t.Fatalf("untrusted proxy: %q", got)
	}
	if got := ClientIP(req, true); got != "198.51.100.2" {
		t.Fatalf("trusted proxy: %q", got)
	}
}

func TestLimiterAndRateLimit(t *testing.T) {
	limiter := NewLimiter(2, time.Hour)
	handler := RateLimit(limiter, false)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	for i := 0; i < 2; i++ {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
		if rec.Code != http.StatusNoContent {
			t.Fatalf("request %d: %d", i, rec.Code)
		}
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") == "" {
		t.Fatalf("third request: %d %v", rec.Code, rec.Header())
	}
}

func TestSecurityHeadersAndCSP(t *testing.T) {
	handler := SecurityHeaders("http://example.test", false)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	csp := rec.Header().Get("Content-Security-Policy")
	for _, want := range []string{"default-src 'self'", "connect-src 'self' http://example.test", "object-src 'none'"} {
		if !strings.Contains(csp, want) {
			t.Fatalf("CSP missing %q: %s", want, csp)
		}
	}
	if rec.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatal("missing frame options")
	}
}

func TestHSTSTrustsForwardedProtoOnlyBehindProxy(t *testing.T) {
	for _, trust := range []bool{false, true} {
		handler := SecurityHeaders("https://example.test", trust)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {}))
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.Header.Set("X-Forwarded-Proto", "https")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if got := rec.Header().Get("Strict-Transport-Security") != ""; got != trust {
			t.Fatalf("trust=%v: HSTS=%v", trust, got)
		}
	}
}

func TestStoredLimiterFailsClosed(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	if ok, _ := NewStoredLimiter(db, "login", 10, time.Minute).Allow("ip"); ok {
		t.Fatal("broken store allowed the request")
	}
}
