// Package httpx contains small helpers for writing JSON APIs.
package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
)

// MaxBodyBytes is the default maximum request body size.
const MaxBodyBytes = 4 << 20

// Error codes used across the API.
const (
	CodeUnauthorized   = "unauthorized"
	CodeForbidden      = "forbidden"
	CodeNotFound       = "not_found"
	CodeInvalid        = "invalid"
	CodeConflict       = "conflict"
	CodeRateLimited    = "rate_limited"
	CodeInternal       = "internal_error"
	CodeTOTPRequired   = "totp_required"
	CodeAppVersion     = "app_version"
	CodeTwoFactorSetup = "two_factor_setup_required"
	CodeUpstream       = "upstream_unavailable"
)

// ErrorBody is the payload of an API error response.
type ErrorBody struct {
	Error   string `json:"error"`
	Message string `json:"message"`
}

// WriteJSON writes v as a JSON response with the given status code.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if v == nil {
		return
	}
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Error("write json response", "error", err)
	}
}

// WriteError writes a structured JSON error response.
func WriteError(w http.ResponseWriter, status int, code, message string) {
	WriteJSON(w, status, ErrorBody{Error: code, Message: message})
}

// Unauthorized writes a 401 response.
func Unauthorized(w http.ResponseWriter) {
	WriteError(w, http.StatusUnauthorized, CodeUnauthorized, "Authentication is required.")
}

// Forbidden writes a 403 response.
func Forbidden(w http.ResponseWriter) {
	WriteError(w, http.StatusForbidden, CodeForbidden, "You do not have permission to do this.")
}

// NotFound writes a 404 response.
func NotFound(w http.ResponseWriter, message string) {
	WriteError(w, http.StatusNotFound, CodeNotFound, message)
}

// Invalid writes a 400 response.
func Invalid(w http.ResponseWriter, message string) {
	WriteError(w, http.StatusBadRequest, CodeInvalid, message)
}

// Conflict writes a 409 response.
func Conflict(w http.ResponseWriter, message string) {
	WriteError(w, http.StatusConflict, CodeConflict, message)
}

// Internal logs err and writes a generic 500 response.
func Internal(w http.ResponseWriter, err error) {
	slog.Error("request failed", "error", err)
	WriteError(w, http.StatusInternalServerError, CodeInternal, "An unexpected error occurred.")
}

// DecodeJSON decodes a JSON request body with a size limit and strict field checking.
func DecodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, MaxBodyBytes)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dst); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			WriteError(w, http.StatusRequestEntityTooLarge, CodeInvalid, "Request body is too large.")
			return false
		}
		Invalid(w, "Request body is not valid JSON: "+err.Error())
		return false
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		Invalid(w, "Request body must contain a single JSON object.")
		return false
	}
	return true
}
