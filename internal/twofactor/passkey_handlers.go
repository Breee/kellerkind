package twofactor

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/httpx"
	"github.com/Breee/kellerkind/internal/middleware"
	"github.com/Breee/kellerkind/internal/users"
)

// PasskeyHandler exposes the WebAuthn routes. The unauthenticated routes must
// be wrapped in the login rate limiter by the server.
type PasskeyHandler struct {
	passkeys   *Passkeys
	users      *users.Store
	auth       *auth.Service
	store      *Store
	trustProxy bool
}

// NewPasskeyHandler wires passkey endpoints to their dependencies.
func NewPasskeyHandler(p *Passkeys, store *users.Store, authService *auth.Service, twoFactor *Store, trustProxy bool) *PasskeyHandler {
	return &PasskeyHandler{passkeys: p, users: store, auth: authService, store: twoFactor, trustProxy: trustProxy}
}

type passkeyFinishRequest struct {
	SessionID  string          `json:"session_id"`
	Credential json.RawMessage `json:"credential"`
	Name       string          `json:"name"`
}

func invalidCeremony(w http.ResponseWriter) {
	httpx.Invalid(w, "The passkey ceremony is missing, expired or already used.")
}

func invalidPasskey(w http.ResponseWriter) {
	httpx.WriteError(w, http.StatusUnauthorized, httpx.CodeUnauthorized, auth.InvalidCredentialsMessage)
}

func setupLinkGone(w http.ResponseWriter) {
	httpx.Conflict(w, "This setup link is invalid, expired or already used.")
}

// available refuses every passkey route with a documented, stable error when
// BASE_URL has an IP host and WebAuthn could not be configured.
func (h *PasskeyHandler) available(w http.ResponseWriter) bool {
	if h.passkeys.Available() {
		return true
	}
	httpx.WriteError(w, http.StatusConflict, httpx.CodeInvalid,
		"Passkeys need a host name; set BASE_URL to a domain or localhost.")
	return false
}

// HandleSetupBegin starts a resident-key, user-verified credential creation
// for a valid setup link.
func (h *PasskeyHandler) HandleSetupBegin(w http.ResponseWriter, r *http.Request) {
	if !h.available(w) {
		return
	}
	user, err := h.users.SetupUser(r.Context(), chi.URLParam(r, "token"))
	if errors.Is(err, users.ErrNotFound) {
		setupLinkGone(w)
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	options, id, err := h.passkeys.BeginRegister(r.Context(), user.ID, user.UserHandle, user.Username)
	if errors.Is(err, ErrTooManyKeys) {
		httpx.Conflict(w, "This account already has the maximum number of passkeys.")
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"session_id": id, "options": options.Response})
}

// HandleSetupFinish stores the credential and consumes the setup link in one
// transaction, then signs the user in.
func (h *PasskeyHandler) HandleSetupFinish(w http.ResponseWriter, r *http.Request) {
	if !h.available(w) {
		return
	}
	token := chi.URLParam(r, "token")
	user, err := h.users.SetupUser(r.Context(), token)
	if errors.Is(err, users.ErrNotFound) {
		setupLinkGone(w)
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	var req passkeyFinishRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	session, ok := h.passkeys.take(req.SessionID, "register")
	if !ok || !bytes.Equal(session.UserID, []byte(user.UserHandle)) {
		invalidCeremony(w)
		return
	}
	credential, err := h.passkeys.VerifyRegister(r.Context(), user.ID, session, req.Credential)
	if err != nil {
		invalidPasskey(w)
		return
	}
	tx, err := h.passkeys.db.BeginTx(r.Context(), nil)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	if _, _, err := h.passkeys.InsertCredential(r.Context(), tx, user.ID, user.UserHandle, req.Name, credential); err != nil {
		httpx.Internal(w, err)
		return
	}
	if err := h.users.ConsumeSetupTokenTx(r.Context(), tx, token); err != nil {
		if errors.Is(err, users.ErrNotFound) {
			setupLinkGone(w)
		} else {
			httpx.Internal(w, err)
		}
		return
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(w, err)
		return
	}
	missing, err := h.auth.TwoFactorSetupRequired(r.Context(), user.Identity())
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	if err := h.auth.StartSession(w, r, user.ID); err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"signed_in": true, "two_factor_setup_required": missing,
	})
}

// HandleLoginBegin starts a usernameless, discoverable assertion.
func (h *PasskeyHandler) HandleLoginBegin(w http.ResponseWriter, r *http.Request) {
	if !h.available(w) {
		return
	}
	options, id, err := h.passkeys.BeginDiscoverableLogin()
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"session_id": id, "options": options.Response})
}

// HandleLoginFinish verifies the assertion and signs in. A passkey login is a
// complete two-factor sign-in, so it never asks for TOTP.
func (h *PasskeyHandler) HandleLoginFinish(w http.ResponseWriter, r *http.Request) {
	if !h.available(w) {
		return
	}
	ipKey := auth.IPKey(middleware.ClientIP(r, h.trustProxy))
	if h.auth.CheckLockout(w, r, ipKey) {
		return
	}
	var req passkeyFinishRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	session, ok := h.passkeys.take(req.SessionID, "login")
	if !ok {
		invalidCeremony(w)
		return
	}
	userID, credential, err := h.passkeys.VerifyLogin(r.Context(), session, req.Credential)
	if err != nil {
		h.auth.RecordFailure(r, ipKey)
		invalidPasskey(w)
		return
	}
	identity, err := h.users.IdentityByID(r.Context(), userID)
	if err != nil || !identity.Active {
		invalidPasskey(w)
		return
	}
	if err := h.passkeys.UpdateCredential(r.Context(), userID, credential); err != nil {
		httpx.Internal(w, err)
		return
	}
	h.auth.SignIn(w, r, identity, ipKey)
}

// HandleAddBegin starts credential creation for the signed-in user.
func (h *PasskeyHandler) HandleAddBegin(w http.ResponseWriter, r *http.Request) {
	if !h.available(w) {
		return
	}
	identity, ok := auth.IdentityFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	options, id, err := h.passkeys.BeginRegister(r.Context(), identity.ID, identity.UserHandle, identity.Username)
	if errors.Is(err, ErrTooManyKeys) {
		httpx.Conflict(w, "This account already has the maximum number of passkeys.")
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"session_id": id, "options": options.Response})
}

// HandleAddFinish adds a passkey to the signed-in account.
func (h *PasskeyHandler) HandleAddFinish(w http.ResponseWriter, r *http.Request) {
	if !h.available(w) {
		return
	}
	identity, ok := auth.IdentityFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	var req passkeyFinishRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	session, ok := h.passkeys.take(req.SessionID, "register")
	if !ok || !bytes.Equal(session.UserID, []byte(identity.UserHandle)) {
		invalidCeremony(w)
		return
	}
	credential, err := h.passkeys.VerifyRegister(r.Context(), identity.ID, session, req.Credential)
	if err != nil {
		invalidPasskey(w)
		return
	}
	id, created, err := h.passkeys.InsertCredential(r.Context(), h.passkeys.db, identity.ID, identity.UserHandle, req.Name, credential)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"id": id, "name": strings.TrimSpace(req.Name), "created_at": created})
}

// HandleList returns the signed-in user's passkeys.
func (h *PasskeyHandler) HandleList(w http.ResponseWriter, r *http.Request) {
	if !h.available(w) {
		return
	}
	identity, ok := auth.IdentityFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	keys, err := h.passkeys.List(r.Context(), identity.ID)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"passkeys": keys})
}

// HandleDelete removes one passkey, but never the last sign-in method.
func (h *PasskeyHandler) HandleDelete(w http.ResponseWriter, r *http.Request) {
	if !h.available(w) {
		return
	}
	identity, ok := auth.IdentityFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		httpx.Invalid(w, "Invalid passkey id.")
		return
	}
	keys, err := h.passkeys.List(r.Context(), identity.ID)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	if len(keys) == 1 && keys[0].ID == id {
		user, err := h.users.GetByID(r.Context(), identity.ID)
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		if user.PasswordHash == "" {
			totp, err := h.store.TOTPEnabled(r.Context(), identity.ID)
			if err != nil {
				httpx.Internal(w, err)
				return
			}
			if !totp {
				httpx.Conflict(w, "This is the last way to sign in. Add a password or TOTP first.")
				return
			}
		}
	}
	deleted, err := h.passkeys.Delete(r.Context(), identity.ID, id)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	if !deleted {
		httpx.NotFound(w, "Passkey not found.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
