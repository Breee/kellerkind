package auth

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/Breee/kellerkind/internal/httpx"
	"github.com/Breee/kellerkind/internal/middleware"
)

// Error codes of the second login step.
const (
	CodeTOTPRequired = "totp_required"
	CodeInvalidCode  = "invalid_code"
)

// InvalidCredentialsMessage is the uniform answer for every failed login.
const InvalidCredentialsMessage = "Invalid credentials"

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
	TOTP     string `json:"totp"`
	Code     string `json:"code"`
}

type identityResponse struct {
	Authenticated          bool     `json:"authenticated"`
	ID                     string   `json:"id,omitempty"`
	Username               string   `json:"username,omitempty"`
	DisplayName            string   `json:"display_name,omitempty"`
	Role                   string   `json:"role,omitempty"`
	Locale                 string   `json:"locale,omitempty"`
	Permissions            []string `json:"permissions"`
	HasPassword            bool     `json:"has_password"`
	HasTOTP                bool     `json:"has_totp"`
	HasPasskey             bool     `json:"has_passkey"`
	PasskeysAvailable      bool     `json:"passkeys_available"`
	TwoFactorSetupRequired bool     `json:"two_factor_setup_required"`
}

func newIdentityResponse(identity Identity, totp, passkey, available bool) identityResponse {
	permissions := PermissionsForRole(identity.Role)
	sort.Strings(permissions)
	return identityResponse{
		Authenticated: true, ID: identity.ID, Username: identity.Username,
		DisplayName: identity.DisplayName, Role: identity.Role, Locale: identity.Locale,
		Permissions: permissions, HasPassword: identity.PasswordHash != "",
		HasTOTP: totp, HasPasskey: passkey, PasskeysAvailable: available,
		TwoFactorSetupRequired: identity.TwoFactorSetupRequired,
	}
}

func (s *Service) meFlags(ctx context.Context, identity Identity) (totp, passkey bool, err error) {
	if s.secondFactor != nil {
		totp, err = s.secondFactor.TOTPEnabled(ctx, identity.ID)
		if err != nil {
			return false, false, err
		}
	}
	if s.passkeys != nil {
		var n int
		n, err = s.passkeys.Count(ctx, identity.ID)
		if err != nil {
			return false, false, err
		}
		passkey = n > 0
	}
	return totp, passkey, nil
}

// passkeysAvailable reports whether WebAuthn could be configured at all.
func (s *Service) passkeysAvailable() bool {
	return s.passkeys != nil && s.passkeys.Available()
}

// HandleMe returns information about the current session.
func (s *Service) HandleMe(w http.ResponseWriter, r *http.Request) {
	identity, ok := IdentityFrom(r.Context())
	if !ok {
		httpx.WriteJSON(w, http.StatusOK, identityResponse{Authenticated: false, Permissions: []string{}, PasskeysAvailable: s.passkeysAvailable()})
		return
	}
	totp, passkey, err := s.meFlags(r.Context(), identity)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, newIdentityResponse(identity, totp, passkey, s.passkeysAvailable()))
}

// HandleLogin authenticates a user and starts a session.
func (s *Service) HandleLogin(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	userKey := UserKey(req.Username)
	ipKey := IPKey(middleware.ClientIP(r, s.trustProxy))
	if s.locked(w, r, userKey, ipKey) {
		return
	}
	identity, err := s.authenticateCredentials(r.Context(), req.Username, req.Password)
	if err != nil {
		if errors.Is(err, ErrInvalidCredentials) {
			s.loginFailed(w, r, userKey, ipKey)
			return
		}
		httpx.Internal(w, err)
		return
	}

	if required, err := s.secondStepRequired(r.Context(), identity); err != nil {
		httpx.Internal(w, err)
		return
	} else if required {
		code := strings.TrimSpace(req.TOTP)
		if code == "" {
			code = strings.TrimSpace(req.Code)
		}
		if code == "" {
			httpx.WriteError(w, http.StatusUnauthorized, CodeTOTPRequired, "A login code is required.")
			return
		}
		ok, err := s.secondFactor.Verify(r.Context(), identity.ID, code)
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		if !ok {
			s.loginFailed(w, r, userKey, ipKey)
			return
		}
	}
	s.signIn(w, r, identity, userKey, ipKey)
}

// HandleLogout ends the current session.
func (s *Service) HandleLogout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(s.cookieName()); err == nil && cookie.Value != "" {
		if err := s.sessions.Delete(r.Context(), cookie.Value); err != nil {
			httpx.Internal(w, err)
			return
		}
	}
	s.ClearSessionCookie(w)
	httpx.WriteJSON(w, http.StatusOK, map[string]bool{"success": true})
}

// locked answers with 429 after too many failures for the account or the IP.
func (s *Service) locked(w http.ResponseWriter, r *http.Request, keys ...string) bool {
	if s.lockouts == nil {
		return false
	}
	for _, key := range keys {
		wait, err := s.lockouts.Locked(r.Context(), key)
		if err != nil {
			httpx.Internal(w, err)
			return true
		}
		if wait > 0 {
			w.Header().Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
			httpx.WriteError(w, http.StatusTooManyRequests, httpx.CodeRateLimited, "Too many failed logins. Please try again later.")
			return true
		}
	}
	return false
}

func (s *Service) loginFailed(w http.ResponseWriter, r *http.Request, keys ...string) {
	if s.lockouts != nil {
		for _, key := range keys {
			if _, err := s.lockouts.Fail(r.Context(), key); err != nil {
				httpx.Internal(w, err)
				return
			}
		}
	}
	httpx.WriteError(w, http.StatusUnauthorized, httpx.CodeUnauthorized, InvalidCredentialsMessage)
}

// CheckLockout answers 429 when one of keys is locked. It is used by the
// unauthenticated passkey routes, which share the password login lockout.
func (s *Service) CheckLockout(w http.ResponseWriter, r *http.Request, keys ...string) bool {
	return s.locked(w, r, keys...)
}

// RecordFailure records a failed sign-in attempt without writing a response.
func (s *Service) RecordFailure(r *http.Request, keys ...string) {
	if s.lockouts == nil {
		return
	}
	for _, key := range keys {
		if _, err := s.lockouts.Fail(r.Context(), key); err != nil {
			slog.Error("record login failure", "error", err)
		}
	}
}

// SignIn completes a sign-in from a passkey assertion. The caller must have
// already verified the assertion; the response is the same as /api/login.
func (s *Service) SignIn(w http.ResponseWriter, r *http.Request, identity Identity, keys ...string) {
	s.signIn(w, r, identity, keys...)
}

func (s *Service) signIn(w http.ResponseWriter, r *http.Request, identity Identity, keys ...string) {
	if s.lockouts != nil {
		if err := s.lockouts.Reset(r.Context(), keys...); err != nil {
			httpx.Internal(w, err)
			return
		}
	}
	missing, err := s.twoFactorMissing(r.Context(), identity)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	identity.TwoFactorSetupRequired = missing
	if err := s.StartSession(w, r, identity.ID); err != nil {
		httpx.Internal(w, err)
		return
	}
	totp, passkey, err := s.meFlags(r.Context(), identity)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, newIdentityResponse(identity, totp, passkey, s.passkeysAvailable()))
}

type sessionResponse struct {
	ID         string    `json:"id"`
	UserAgent  string    `json:"user_agent"`
	CreatedAt  time.Time `json:"created_at"`
	LastSeenAt time.Time `json:"last_seen_at"`
	ExpiresAt  time.Time `json:"expires_at"`
	Current    bool      `json:"current"`
}

// HandleSessions lists where the user is signed in.
func (s *Service) HandleSessions(w http.ResponseWriter, r *http.Request) {
	current, _ := SessionFrom(r.Context())
	sessions, err := s.sessions.List(r.Context(), current.UserID)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	out := make([]sessionResponse, 0, len(sessions))
	for _, session := range sessions {
		out = append(out, sessionResponse{
			ID: session.Key, UserAgent: session.UserAgent, CreatedAt: session.CreatedAt,
			LastSeenAt: session.LastSeenAt, ExpiresAt: session.ExpiresAt, Current: session.Key == current.Key,
		})
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"sessions": out})
}

// HandleEndSession signs one of the user's devices out.
func (s *Service) HandleEndSession(w http.ResponseWriter, r *http.Request) {
	current, _ := SessionFrom(r.Context())
	key := chi.URLParam(r, "id")
	if err := s.sessions.DeleteKey(r.Context(), current.UserID, key); err != nil {
		httpx.Internal(w, err)
		return
	}
	if key == current.Key {
		s.ClearSessionCookie(w)
	}
	w.WriteHeader(http.StatusNoContent)
}

// HandleEndOtherSessions signs the user out everywhere but here.
func (s *Service) HandleEndOtherSessions(w http.ResponseWriter, r *http.Request) {
	current, _ := SessionFrom(r.Context())
	if err := s.sessions.DeleteOthers(r.Context(), current.UserID, current.Key); err != nil {
		httpx.Internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
