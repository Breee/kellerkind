package users

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/httpx"
)

// Handler exposes user endpoints.
type Handler struct {
	store   *Store
	auth    *auth.Service
	baseURL string
}

// NewHandler creates a user handler.
func NewHandler(store *Store, authService *auth.Service, baseURL string) *Handler {
	return &Handler{store: store, auth: authService, baseURL: strings.TrimRight(baseURL, "/")}
}

type userResponse struct {
	ID          string    `json:"id"`
	Username    string    `json:"username"`
	DisplayName string    `json:"display_name"`
	Role        string    `json:"role"`
	Active      bool      `json:"active"`
	Locale      string    `json:"locale"`
	CreatedAt   time.Time `json:"created_at"`
	LastSeenAt  any       `json:"last_seen_at"`
	TOTP        bool      `json:"totp"`
}

func toResponse(user User) userResponse {
	var seen any
	if user.LastSeenAt.Valid {
		seen = user.LastSeenAt.String
	}
	return userResponse{
		ID: user.ID, Username: user.Username, DisplayName: user.DisplayName,
		Role: user.Role, Active: user.Active, Locale: user.Locale,
		CreatedAt: user.CreatedAt, LastSeenAt: seen, TOTP: user.TOTP,
	}
}

// HandleList returns the household's accounts.
func (h *Handler) HandleList(w http.ResponseWriter, r *http.Request) {
	all, err := h.store.List(r.Context())
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	out := make([]userResponse, 0, len(all))
	for _, user := range all {
		out = append(out, toResponse(user))
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"users": out})
}

type createRequest struct {
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	Role        string `json:"role"`
}

// HandleCreate creates an account and returns its one-time setup link.
func (h *Handler) HandleCreate(w http.ResponseWriter, r *http.Request) {
	var req createRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if !ValidUsername(NormalizeUsername(req.Username)) || len([]rune(req.DisplayName)) > 80 {
		httpx.Invalid(w, "Username must be 3-32 characters of a-z, 0-9, '.', '_' or '-'.")
		return
	}
	if !auth.IsValidRole(req.Role) {
		httpx.Invalid(w, "Role must be admin or member.")
		return
	}
	user, err := h.store.Create(r.Context(), CreateParams{Username: req.Username, DisplayName: req.DisplayName, Role: req.Role})
	if errors.Is(err, ErrUsernameTaken) {
		httpx.Conflict(w, "This username is already taken.")
		return
	}
	if errors.Is(err, ErrMemberLimit) {
		httpx.Conflict(w, "The household already has 20 members.")
		return
	}
	if err != nil {
		httpx.Invalid(w, err.Error())
		return
	}
	url, err := h.newSetupURL(r, user.ID)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]string{"id": user.ID, "setup_url": url})
}

func (h *Handler) newSetupURL(r *http.Request, userID string) (string, error) {
	token, err := h.store.CreateSetupToken(r.Context(), userID)
	if err != nil {
		return "", err
	}
	return h.baseURL + "/setup/" + token, nil
}

// HandleSetupLink issues a fresh setup link, invalidating older ones.
func (h *Handler) HandleSetupLink(w http.ResponseWriter, r *http.Request) {
	user, ok := h.target(w, r)
	if !ok {
		return
	}
	url, err := h.newSetupURL(r, user.ID)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"setup_url": url})
}

// HandleSetupInfo returns the display name shown on the setup page.
func (h *Handler) HandleSetupInfo(w http.ResponseWriter, r *http.Request) {
	user, err := h.store.SetupUser(r.Context(), chi.URLParam(r, "token"))
	if errors.Is(err, ErrNotFound) {
		setupNotFound(w)
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"username": user.Username, "display_name": user.DisplayName,
		"locale": user.Locale, "valid": true,
	})
}

// HandleSetupRedeem sets the password, consumes the link and signs the user in.
func (h *Handler) HandleSetupRedeem(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Password string `json:"password"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if err := auth.ValidatePassword(req.Password); err != nil {
		httpx.Invalid(w, "The password must be at least 10 characters long.")
		return
	}
	token := chi.URLParam(r, "token")
	user, err := h.store.SetupUser(r.Context(), token)
	if err == nil {
		_, err = h.store.RedeemSetupToken(r.Context(), token, req.Password)
	}
	if errors.Is(err, ErrNotFound) {
		setupNotFound(w)
		return
	}
	if err != nil {
		httpx.Invalid(w, err.Error())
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

func setupNotFound(w http.ResponseWriter) {
	httpx.NotFound(w, "This link is invalid or has expired.")
}

// HandleSetActive deactivates or reactivates an account.
func (h *Handler) HandleSetActive(w http.ResponseWriter, r *http.Request) {
	user, ok := h.target(w, r)
	if !ok {
		return
	}
	var req struct {
		Active bool `json:"active"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if user.Role == auth.RoleAdmin && user.Active && !req.Active {
		n, err := h.store.ActiveAdmins(r.Context())
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		if n <= 1 {
			httpx.Conflict(w, "The last administrator cannot be deactivated.")
			return
		}
	}
	if err := h.store.SetActive(r.Context(), user.ID, req.Active); errors.Is(err, ErrLastAdmin) {
		httpx.Conflict(w, "The last administrator cannot be deactivated.")
		return
	} else if err != nil {
		httpx.Internal(w, err)
		return
	}
	if !req.Active {
		if err := h.auth.EndSessions(r.Context(), user.ID); err != nil {
			httpx.Internal(w, err)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

// HandleSetRole changes a user's role.
func (h *Handler) HandleSetRole(w http.ResponseWriter, r *http.Request) {
	user, ok := h.target(w, r)
	if !ok {
		return
	}
	var req struct {
		Role string `json:"role"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if !auth.IsValidRole(req.Role) {
		httpx.Invalid(w, "Role must be admin or member.")
		return
	}
	if user.Role == auth.RoleAdmin && req.Role != auth.RoleAdmin {
		n, err := h.store.AdminCount(r.Context())
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		if n <= 1 {
			httpx.Conflict(w, "The last administrator cannot be demoted.")
			return
		}
	}
	if req.Role == auth.RoleMember {
		n, err := h.store.MemberCount(r.Context())
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		if user.Role != auth.RoleMember && n >= MaxMembers {
			httpx.Conflict(w, "The household already has 20 members.")
			return
		}
	}
	if err := h.store.SetRole(r.Context(), user.ID, req.Role); errors.Is(err, ErrLastAdmin) {
		httpx.Conflict(w, "The last administrator cannot be demoted.")
		return
	} else if err != nil {
		httpx.Internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// HandleDelete removes an account.
func (h *Handler) HandleDelete(w http.ResponseWriter, r *http.Request) {
	user, ok := h.target(w, r)
	if !ok {
		return
	}
	if user.Role == auth.RoleAdmin {
		n, err := h.store.AdminCount(r.Context())
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		if n <= 1 {
			httpx.Conflict(w, "The last administrator cannot be deleted.")
			return
		}
	}
	if err := h.store.Delete(r.Context(), user.ID); errors.Is(err, ErrLastAdmin) {
		httpx.Conflict(w, "The last administrator cannot be deleted.")
		return
	} else if err != nil {
		httpx.Internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// HandleChangePassword changes the signed-in user's password and ends other sessions.
func (h *Handler) HandleChangePassword(w http.ResponseWriter, r *http.Request) {
	identity, ok := auth.IdentityFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	var req struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
		Current         string `json:"current"`
		Password        string `json:"password"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.CurrentPassword == "" {
		req.CurrentPassword = req.Current
	}
	if req.NewPassword == "" {
		req.NewPassword = req.Password
	}
	user, err := h.store.GetByID(r.Context(), identity.ID)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	if ok, err := auth.VerifyPassword(req.CurrentPassword, user.PasswordHash); err != nil || !ok {
		httpx.WriteError(w, http.StatusBadRequest, httpx.CodeInvalid, "The current password is not correct.")
		return
	}
	if err := auth.ValidatePassword(req.NewPassword); err != nil {
		httpx.Invalid(w, "The new password must be at least 10 characters long.")
		return
	}
	if err := h.store.SetPassword(r.Context(), user.ID, req.NewPassword); err != nil {
		httpx.Internal(w, err)
		return
	}
	if err := h.auth.RenewSession(w, r); err != nil {
		httpx.Internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// HandleSetLocale changes the signed-in user's language.
func (h *Handler) HandleSetLocale(w http.ResponseWriter, r *http.Request) {
	identity, ok := auth.IdentityFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	var req struct {
		Locale string `json:"locale"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if err := h.store.SetLocale(r.Context(), identity.ID, req.Locale); err != nil {
		httpx.Invalid(w, "Locale must be de or en.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) target(w http.ResponseWriter, r *http.Request) (User, bool) {
	id := chi.URLParam(r, "id")
	user, err := h.store.GetByID(r.Context(), id)
	if errors.Is(err, ErrNotFound) {
		httpx.NotFound(w, "User not found.")
		return User{}, false
	}
	if err != nil {
		httpx.Internal(w, err)
		return User{}, false
	}
	return user, true
}
