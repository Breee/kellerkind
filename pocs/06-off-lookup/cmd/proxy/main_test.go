package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Breee/kellerkind/pocs/06-off-lookup/off"
)

func TestLookupHandlerEmitsInertJSON(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		io.WriteString(w, `{"status":"success","result":{"id":"product_found"},"product":{"product_name":"<script>alert(1)</script>","brands":"B","quantity":"Q"}}`)
	}))
	defer up.Close()
	client := &off.Client{BaseURL: up.URL, HTTPClient: up.Client(), Cache: off.NewMemoryCache()}
	mux := http.NewServeMux()
	mux.Handle("GET /api/lookup/barcode/{code}", lookupHandler(client))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/lookup/barcode/3017620422003", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	ct := rec.Header().Get("Content-Type")
	if !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("Content-Type = %q, want application/json", ct)
	}
	body := rec.Body.String()
	if strings.Contains(body, "<script>") {
		t.Fatalf("raw markup in response: %s", body)
	}
	var p off.Product
	if err := json.Unmarshal([]byte(body), &p); err != nil {
		t.Fatal(err)
	}
	if p.Name != "<script>alert(1)</script>" {
		t.Fatalf("name = %q", p.Name)
	}
	t.Logf("proxy: Content-Type=%s body=%s", ct, strings.TrimSpace(body))
}

func TestLookupHandlerStatusCodes(t *testing.T) {
	client := &off.Client{BaseURL: "http://127.0.0.1:1", HTTPClient: &http.Client{}, Cache: off.NewMemoryCache()}
	mux := http.NewServeMux()
	mux.Handle("GET /api/lookup/barcode/{code}", lookupHandler(client))
	for _, tc := range []struct {
		code string
		want int
	}{
		{"abc", http.StatusBadRequest},
		{"4006040197219", http.StatusBadGateway}, // connection refused: upstream error
	} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/lookup/barcode/"+tc.code, nil))
		if rec.Code != tc.want {
			t.Errorf("%s: status = %d, want %d", tc.code, rec.Code, tc.want)
		}
	}
}
