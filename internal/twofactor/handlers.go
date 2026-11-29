package twofactor

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/httpx"
)

// Handler exposes TOTP management for the signed-in user.
type Handler struct {
	store *Store
	auth  *auth.Service
}

// NewHandler creates the handler.
func NewHandler(store *Store, authService *auth.Service) *Handler {
	return &Handler{store: store, auth: authService}
}

func (h *Handler) renewed(w http.ResponseWriter, r *http.Request) bool {
	if err := h.auth.RenewSession(w, r); err != nil {
		httpx.Internal(w, err)
		return false
	}
	return true
}

type codeRequest struct {
	Code string `json:"code"`
}

// HandleBegin starts TOTP enrolment.
func (h *Handler) HandleBegin(w http.ResponseWriter, r *http.Request) {
	identity, _ := auth.IdentityFrom(r.Context())
	secret, url, err := h.store.Begin(r.Context(), identity.ID, identity.Username)
	if errors.Is(err, ErrAlreadyEnabled) {
		httpx.Conflict(w, "Two-factor login is already enabled.")
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"secret": secret, "url": url})
}

// HandleConfirm activates TOTP and returns recovery codes once.
func (h *Handler) HandleConfirm(w http.ResponseWriter, r *http.Request) {
	identity, _ := auth.IdentityFrom(r.Context())
	var req codeRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	codes, err := h.store.Confirm(r.Context(), identity.ID, req.Code)
	if errors.Is(err, ErrInvalidCode) {
		httpx.WriteError(w, http.StatusBadRequest, auth.CodeInvalidCode, "The code is not correct.")
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	if !h.renewed(w, r) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, map[string][]string{"recovery_codes": codes})
}

// HandleDisable switches TOTP off after verifying a code or recovery code.
func (h *Handler) HandleDisable(w http.ResponseWriter, r *http.Request) {
	identity, _ := auth.IdentityFrom(r.Context())
	var req codeRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	ok, err := h.store.Verify(r.Context(), identity.ID, req.Code)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	if !ok {
		httpx.WriteError(w, http.StatusBadRequest, auth.CodeInvalidCode, "The code is not correct.")
		return
	}
	if err := h.store.Disable(r.Context(), identity.ID); err != nil {
		httpx.Internal(w, err)
		return
	}
	if !h.renewed(w, r) {
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// HandleReset removes another user's TOTP (admin recovery).
func (h *Handler) HandleReset(w http.ResponseWriter, r *http.Request) {
	userID, ok := userIDFromPath(w, r)
	if !ok {
		return
	}
	if err := h.store.Disable(r.Context(), userID); err != nil {
		httpx.Internal(w, err)
		return
	}
	if err := h.auth.EndSessions(r.Context(), userID); err != nil {
		httpx.Internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func userIDFromPath(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := chi.URLParam(r, "id")
	if id == "" {
		httpx.NotFound(w, "User not found.")
		return "", false
	}
	return id, true
}
