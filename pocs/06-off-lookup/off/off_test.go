package off_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Breee/kellerkind/pocs/06-off-lookup/off"
)

const code = "3017620422003"

func testClient(t *testing.T, h http.HandlerFunc) (*off.Client, *httptest.Server) {
	t.Helper()
	s := httptest.NewServer(h)
	t.Cleanup(s.Close)
	return &off.Client{BaseURL: s.URL, HTTPClient: s.Client(), Cache: off.NewMemoryCache()}, s
}

func TestFound(t *testing.T) {
	var ua, fields, method string
	client, _ := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		ua = r.Header.Get("User-Agent")
		fields = r.URL.Query().Get("fields")
		method = r.Method
		if r.URL.Path != "/api/v3/product/"+code+".json" {
			t.Errorf("path = %q", r.URL.Path)
		}
		fmt.Fprintf(w, `{"status":"success","result":{"id":"product_found"},"code":%q,"product":{"product_name":"Nutella","product_name_de":"Nutella DE","brands":"Ferrero, Nutella","quantity":"400 g e"}}`, code)
	})
	p, err := client.Lookup(context.Background(), code)
	if err != nil {
		t.Fatalf("Lookup: %v", err)
	}
	if p.Name != "Nutella" || p.Brand != "Ferrero, Nutella" || p.Quantity != "400 g e" {
		t.Fatalf("product = %+v", p)
	}
	if ua != off.UserAgent {
		t.Errorf("User-Agent = %q", ua)
	}
	if fields != "product_name,product_name_de,brands,quantity" {
		t.Errorf("fields = %q", fields)
	}
	if method != http.MethodGet {
		t.Errorf("method = %q", method)
	}
	t.Logf("found: %+v; UA=%q fields=%q", p, ua, fields)
}

func TestNotFound(t *testing.T) {
	t.Run("http404", func(t *testing.T) {
		client, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNotFound)
		})
		_, err := client.Lookup(context.Background(), code)
		if !errors.Is(err, off.ErrNotFound) {
			t.Fatalf("err = %v, want ErrNotFound", err)
		}
	})
	t.Run("statusFailure", func(t *testing.T) {
		client, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
			fmt.Fprintf(w, `{"status":"failure","result":{"id":"product_not_found","name":"Product not found"},"errors":[{"message":{"id":"product_not_found"}}],"code":%q}`, code)
		})
		_, err := client.Lookup(context.Background(), code)
		if !errors.Is(err, off.ErrNotFound) {
			t.Fatalf("err = %v, want ErrNotFound", err)
		}
	})
	t.Run("resultProductNotFound", func(t *testing.T) {
		client, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
			fmt.Fprintf(w, `{"status":"failure","result":{"id":"product_not_found"},"code":%q}`, code)
		})
		_, err := client.Lookup(context.Background(), code)
		if !errors.Is(err, off.ErrNotFound) {
			t.Fatalf("err = %v, want ErrNotFound", err)
		}
	})
}

func TestTimeout(t *testing.T) {
	client, _ := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		// Return early when the client gives up, so httptest.Server.Close does
		// not wait out the full 5 s.
		select {
		case <-time.After(5 * time.Second):
			fmt.Fprint(w, `{"status":"success","result":{"id":"product_found"},"product":{"product_name":"late"}}`)
		case <-r.Context().Done():
			return
		}
	})
	start := time.Now()
	_, err := client.Lookup(context.Background(), code)
	elapsed := time.Since(start)
	if err == nil {
		t.Fatal("expected timeout error")
	}
	if elapsed >= 4*time.Second {
		t.Fatalf("took %v, want < 4s (upstream sleeps 5s)", elapsed)
	}
	t.Logf("timeout returned after %v with error %v", elapsed, err)
}

func TestServerErrorAndRetryThrottle(t *testing.T) {
	var calls atomic.Int64
	client, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusServiceUnavailable)
	})
	_, err := client.Lookup(context.Background(), code)
	if err == nil || errors.Is(err, off.ErrNotFound) {
		t.Fatalf("err = %v, want a non-NotFound upstream error", err)
	}
	_, err = client.Lookup(context.Background(), code)
	if err == nil {
		t.Fatal("second lookup should still fail")
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("upstream calls = %d, want 1 (one try per barcode per minute)", got)
	}
	t.Logf("5xx: %v; upstream calls after 2 lookups = %d", err, calls.Load())
}

func TestCacheHitAndNegativeCache(t *testing.T) {
	var foundCalls, missingCalls atomic.Int64
	const missing = "4006040197219"
	foundClient, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
		foundCalls.Add(1)
		fmt.Fprint(w, `{"status":"success","result":{"id":"product_found"},"product":{"product_name":"Cached","brands":"B","quantity":"Q"}}`)
	})
	missingClient, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
		missingCalls.Add(1)
		fmt.Fprintf(w, `{"status":"failure","result":{"id":"product_not_found"},"code":%q}`, missing)
	})
	for i := 0; i < 2; i++ {
		if _, err := foundClient.Lookup(context.Background(), code); err != nil {
			t.Fatal(err)
		}
		if _, err := missingClient.Lookup(context.Background(), missing); !errors.Is(err, off.ErrNotFound) {
			t.Fatalf("err = %v", err)
		}
	}
	if foundCalls.Load() != 1 || missingCalls.Load() != 1 {
		t.Fatalf("upstream calls: found=%d missing=%d, want 1/1", foundCalls.Load(), missingCalls.Load())
	}
	t.Logf("cache hit: upstream calls found=%d missing=%d", foundCalls.Load(), missingCalls.Load())
}

func TestInvalidBarcode(t *testing.T) {
	var calls atomic.Int64
	client, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		fmt.Fprint(w, `{"status":"success","result":{"id":"product_found"},"product":{"product_name":"ok"}}`)
	})
	for _, c := range []string{"", "1234567", "123456789", "12345678901234", "1234abc78901", " 3017620422003", "3017620422003\n"} {
		_, err := client.Lookup(context.Background(), c)
		if !errors.Is(err, off.ErrInvalidBarcode) {
			t.Errorf("%q: err = %v, want ErrInvalidBarcode", c, err)
		}
	}
	if got := calls.Load(); got != 0 {
		t.Fatalf("upstream called %d times for invalid barcodes, want 0", got)
	}
	for _, c := range []string{"12345678", "123456789012", code} {
		if _, err := client.Lookup(context.Background(), c); errors.Is(err, off.ErrInvalidBarcode) {
			t.Errorf("%q: unexpectedly invalid", c)
		}
	}
	if got := calls.Load(); got != 3 {
		t.Fatalf("upstream calls for valid barcodes = %d, want 3", got)
	}
}

func TestSanitisingAndMarkup(t *testing.T) {
	raw := "<script>alert('x')</script>\n\t\u0007" + strings.Repeat("A", 250)
	client, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
		b, _ := json.Marshal(raw)
		fmt.Fprintf(w, `{"status":"success","result":{"id":"product_found"},"product":{"product_name":%s}}`, b)
	})
	p, err := client.Lookup(context.Background(), code)
	if err != nil {
		t.Fatal(err)
	}
	if strings.ContainsAny(p.Name, "\n\t\u0007") {
		t.Errorf("control characters survived: %q", p.Name)
	}
	if got := len([]rune(p.Name)); got != off.MaxTextLength {
		t.Errorf("name length = %d, want %d", got, off.MaxTextLength)
	}
	script := "<script>alert('x')</script>"
	p2, err := func() (off.Product, error) {
		c, _ := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
			b, _ := json.Marshal(script)
			fmt.Fprintf(w, `{"status":"success","result":{"id":"product_found"},"product":{"product_name":%s}}`, b)
		})
		return c.Lookup(context.Background(), code)
	}()
	if err != nil {
		t.Fatal(err)
	}
	if p2.Name != script {
		t.Fatalf("markup was altered: %q", p2.Name)
	}
	b, err := json.Marshal(p2)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "<script>") || !strings.Contains(string(b), `\u003cscript\u003e`) {
		t.Fatalf("JSON is not inert: %s", b)
	}
	var back off.Product
	if err := json.Unmarshal(b, &back); err != nil || back.Name != script {
		t.Fatalf("round trip = %+v, %v", back, err)
	}
	t.Logf("sanitised len=%d, control chars removed; JSON=%s", len([]rune(p.Name)), b)
}

func TestLive(t *testing.T) {
	if os.Getenv("OFF_LIVE") != "1" {
		t.Skip("set OFF_LIVE=1 to run the real network lookup")
	}
	p, err := off.Lookup(context.Background(), code)
	if err != nil {
		t.Fatalf("live lookup failed: %v", err)
	}
	t.Logf("LIVE EAN %s -> name=%q brand=%q quantity=%q", code, p.Name, p.Brand, p.Quantity)
}
