package httpx

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestErrorShape(t *testing.T) {
	rec := httptest.NewRecorder()
	WriteError(rec, http.StatusConflict, CodeConflict, "Nope")
	if rec.Code != http.StatusConflict {
		t.Fatalf("status: %d", rec.Code)
	}
	body := rec.Body.String()
	for _, want := range []string{`"error":"conflict"`, `"message":"Nope"`} {
		if !strings.Contains(body, want) {
			t.Fatalf("body: %s", body)
		}
	}
	if rec.Header().Get("Content-Type") != "application/json; charset=utf-8" {
		t.Fatalf("content type: %q", rec.Header().Get("Content-Type"))
	}
}

func TestDecodeJSONStrict(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"a":1,"b":2}`))
	rec := httptest.NewRecorder()
	var dst struct {
		A int `json:"a"`
	}
	if DecodeJSON(rec, req, &dst) || dst.A != 1 {
		t.Fatalf("strict decode accepted extra field: %+v", dst)
	}
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status: %d", rec.Code)
	}
}
