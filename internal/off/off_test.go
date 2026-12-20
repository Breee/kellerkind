package off

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/Breee/kellerkind/internal/database"
)

const testBarcode = "3017620422003"

func newCacheDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := database.Open(filepath.Join(t.TempDir(), "off.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func upstream(t *testing.T, status int, body string, calls *atomic.Int32) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != "/api/v3/product/"+testBarcode+".json" {
			t.Errorf("path: %s", r.URL.Path)
		}
		if got := r.URL.Query().Get("fields"); got != fields {
			t.Errorf("fields: %q", got)
		}
		if got := r.Header.Get("User-Agent"); got != UserAgent {
			t.Errorf("user agent: %q", got)
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)
	return server
}

func upstreamAny(t *testing.T, status int, body string, calls *atomic.Int32) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)
	return server
}

func TestFoundIsCachedInSQLite(t *testing.T) {
	body := `{"status":"success","result":{"id":"product_found"},"product":{
		"product_name":"Nu\u003cscript\u003etella","brands":"Ferrero","quantity":"400 g"}}`
	var calls atomic.Int32
	server := upstream(t, http.StatusOK, body, &calls)
	db := newCacheDB(t)
	cache := NewSQLCache(db)
	client := &Client{BaseURL: server.URL, HTTPClient: server.Client(), Cache: cache}
	for i := 0; i < 2; i++ {
		product, err := client.Lookup(context.Background(), testBarcode)
		if err != nil {
			t.Fatal(err)
		}
		if product.Name != "Nu<script>tella" || product.Brand != "Ferrero" || product.Quantity != "400 g" {
			t.Fatalf("product: %+v", product)
		}
	}
	// A fresh client with the same cache still does not call upstream.
	fresh := &Client{BaseURL: server.URL, HTTPClient: server.Client(), Cache: cache}
	if _, err := fresh.Lookup(context.Background(), testBarcode); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 1 {
		t.Fatalf("upstream calls: %d", calls.Load())
	}
	var status, name string
	var expires sql.NullString
	if err := db.QueryRow("SELECT status, product_name, expires_at FROM barcode_cache WHERE code = ?", testBarcode).
		Scan(&status, &name, &expires); err != nil {
		t.Fatal(err)
	}
	if status != "found" || name == "" || !expires.Valid {
		t.Fatalf("cache row: %q %q %v", status, name, expires)
	}
	stamp, err := time.Parse(time.RFC3339, expires.String)
	if err != nil {
		t.Fatal(err)
	}
	if delta := time.Until(stamp); delta < 29*24*time.Hour || delta > 31*24*time.Hour {
		t.Fatalf("success TTL: %v", delta)
	}
}

func TestLocalizedNamePreferredWithGenericFallback(t *testing.T) {
	body := `{"status":"success","result":{"id":"product_found"},"product":{
		"product_name":"한국어 이름","product_name_de":"Hafermilch","product_name_en":"Oat milk","brands":"Molkerei","quantity":"1 l"}}`
	var calls atomic.Int32
	server := upstream(t, http.StatusOK, body, &calls)
	client := &Client{BaseURL: server.URL, HTTPClient: server.Client(), Cache: NewSQLCache(newCacheDB(t))}
	for _, tc := range []struct{ locale, want string }{{"de-DE", "Hafermilch"}, {"en-GB", "Oat milk"}, {"de", "Hafermilch"}} {
		product, err := client.LookupLocale(context.Background(), testBarcode, tc.locale)
		if err != nil || product.Name != tc.want {
			t.Fatalf("%s: %+v %v", tc.locale, product, err)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("localized lookups called upstream %d times", calls.Load())
	}
	fallback := `{"status":"success","result":{"id":"product_found"},"product":{"product_name":"Originalname"}}`
	fallbackServer := upstream(t, http.StatusOK, fallback, &calls)
	client = &Client{BaseURL: fallbackServer.URL, HTTPClient: fallbackServer.Client(), Cache: NewMemoryCache()}
	product, err := client.LookupLocale(context.Background(), testBarcode, "de")
	if err != nil || product.Name != "Originalname" {
		t.Fatalf("fallback: %+v %v", product, err)
	}
}

func TestNotFoundIsNegativelyCached(t *testing.T) {
	body := `{"status":"failure","result":{"id":"product_not_found"}}`
	var calls atomic.Int32
	server := upstream(t, http.StatusNotFound, body, &calls)
	dbCache := newCacheDB(t)
	client := &Client{BaseURL: server.URL, HTTPClient: server.Client(), Cache: NewSQLCache(dbCache)}
	for i := 0; i < 2; i++ {
		if _, err := client.Lookup(context.Background(), testBarcode); !errors.Is(err, ErrNotFound) {
			t.Fatalf("lookup %d: %v", i, err)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("upstream calls: %d", calls.Load())
	}
	var status string
	var expires sql.NullString
	if err := dbCache.QueryRow("SELECT status, expires_at FROM barcode_cache WHERE code = ?", testBarcode).
		Scan(&status, &expires); err != nil {
		t.Fatal(err)
	}
	stamp, err := time.Parse(time.RFC3339, expires.String)
	if err != nil || status != "not_found" {
		t.Fatalf("negative cache row: %q %q %v", status, expires.String, err)
	}
	if delta := time.Until(stamp); delta < 23*time.Hour || delta > 25*time.Hour {
		t.Fatalf("not-found TTL: %v", delta)
	}
}

func TestUpstreamErrorIsThrottled(t *testing.T) {
	var calls atomic.Int32
	server := upstream(t, http.StatusServiceUnavailable, `{}`, &calls)
	client := &Client{BaseURL: server.URL, HTTPClient: server.Client(), Cache: NewSQLCache(newCacheDB(t))}
	if _, err := client.Lookup(context.Background(), testBarcode); err == nil {
		t.Fatal("5xx accepted")
	}
	if _, err := client.Lookup(context.Background(), testBarcode); err == nil {
		t.Fatal("throttled error accepted")
	}
	if calls.Load() != 1 {
		t.Fatalf("upstream retried too soon: %d", calls.Load())
	}
}

func TestTimeout(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(4 * time.Second)
		_, _ = w.Write([]byte(`{}`))
	}))
	defer server.Close()
	client := &Client{BaseURL: server.URL, HTTPClient: server.Client(), Cache: NewSQLCache(newCacheDB(t))}
	start := time.Now()
	_, err := client.Lookup(context.Background(), testBarcode)
	if err == nil {
		t.Fatal("slow upstream accepted")
	}
	if elapsed := time.Since(start); elapsed > 3500*time.Millisecond {
		t.Fatalf("deadline not enforced: %v", elapsed)
	}
}

func TestInvalidBarcodeMakesNoCall(t *testing.T) {
	var calls atomic.Int32
	server := upstream(t, http.StatusOK, `{}`, &calls)
	client := &Client{BaseURL: server.URL, HTTPClient: server.Client(), Cache: NewSQLCache(newCacheDB(t))}
	for _, code := range []string{"", "1234567", "123456789", "abcdefgh", "1234 6789"} {
		if _, err := client.Lookup(context.Background(), code); !errors.Is(err, ErrInvalidBarcode) {
			t.Fatalf("%q: %v", code, err)
		}
	}
	if calls.Load() != 0 {
		t.Fatalf("invalid codes called upstream %d times", calls.Load())
	}
}

func TestOutboundQuota(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		_, _ = w.Write([]byte(`{"status":"success","result":{"id":"product_found"},"product":{}}`))
	}))
	defer server.Close()
	client := &Client{
		BaseURL: server.URL, HTTPClient: server.Client(), Cache: NewSQLCache(newCacheDB(t)),
		Quota: &quotaStub{allow: true},
	}
	if _, err := client.Lookup(context.Background(), testBarcode); err != nil {
		t.Fatal(err)
	}
	client.Quota = &quotaStub{allow: false}
	if _, err := client.Lookup(context.Background(), "4006040197219"); !errors.Is(err, ErrRateLimited) {
		t.Fatalf("quota: %v", err)
	}
	if calls.Load() != 1 {
		t.Fatalf("quota did not stop outbound call: %d", calls.Load())
	}
	// A restart reconstructs the cache from SQLite. Its throttle must retain
	// the quota error rather than turning it into a generic upstream failure.
	client.Cache = NewSQLCache(client.Cache.(*SQLCache).db)
	if _, err := client.Lookup(context.Background(), "4006040197219"); !errors.Is(err, ErrRateLimited) {
		t.Fatalf("cached quota: %v", err)
	}
}

type quotaStub struct{ allow bool }

func (q *quotaStub) Allow(string) (bool, time.Duration) { return q.allow, time.Minute }

func TestHandlerShapes(t *testing.T) {
	db := newCacheDB(t)
	makeHandler := func(server *httptest.Server) http.Handler {
		router := chi.NewRouter()
		router.Get("/api/lookup/barcode/{code}", NewHandler(&Client{
			BaseURL: server.URL, HTTPClient: server.Client(), Cache: NewSQLCache(db),
		}).HandleLookup)
		return router
	}
	call := func(handler http.Handler, path string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		return rec
	}
	success := upstreamAny(t, http.StatusOK, `{"status":"success","result":{"id":"product_found"},"product":{"product_name":"Oat","brands":"B","quantity":"1 l"}}`, &atomic.Int32{})
	rec := call(makeHandler(success), "/api/lookup/barcode/"+testBarcode)
	if rec.Code != http.StatusOK {
		t.Fatalf("found: %d %s", rec.Code, rec.Body)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"barcode", "product_name", "brand", "quantity"} {
		if _, ok := body[key]; !ok {
			t.Fatalf("missing %s: %v", key, body)
		}
	}
	if body["product_name"] != "Oat" || body["brand"] != "B" || body["quantity"] != "1 l" {
		t.Fatalf("shape: %v", body)
	}
	if rec = call(makeHandler(success), "/api/lookup/barcode/123"); rec.Code != http.StatusBadRequest ||
		!strings.Contains(rec.Body.String(), `"error":"invalid"`) {
		t.Fatalf("invalid: %d %s", rec.Code, rec.Body)
	}
	missing := upstreamAny(t, http.StatusNotFound, `{"status":"failure","result":{"id":"product_not_found"}}`, &atomic.Int32{})
	if rec = call(makeHandler(missing), "/api/lookup/barcode/4006040197219"); rec.Code != http.StatusNotFound ||
		!strings.Contains(rec.Body.String(), `"error":"not_found"`) {
		t.Fatalf("missing: %d %s", rec.Code, rec.Body)
	}
	failing := upstreamAny(t, http.StatusInternalServerError, `{}`, &atomic.Int32{})
	if rec = call(makeHandler(failing), "/api/lookup/barcode/4006040197218"); rec.Code != http.StatusServiceUnavailable ||
		!strings.Contains(rec.Body.String(), `"error":"upstream_unavailable"`) {
		t.Fatalf("upstream: %d %s", rec.Code, rec.Body)
	}
	limited := chi.NewRouter()
	limited.Get("/api/lookup/barcode/{code}", NewHandler(&Client{
		BaseURL: success.URL, HTTPClient: success.Client(), Cache: NewSQLCache(db), Quota: &quotaStub{allow: false},
	}).HandleLookup)
	if rec = call(limited, "/api/lookup/barcode/036000291452"); rec.Code != http.StatusServiceUnavailable ||
		rec.Header().Get("Retry-After") != "60" || !strings.Contains(rec.Body.String(), `"error":"rate_limited"`) {
		t.Fatalf("quota: %d %s", rec.Code, rec.Body)
	}
}
