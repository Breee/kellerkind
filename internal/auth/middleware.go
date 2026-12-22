package auth

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/Breee/kellerkind/internal/httpx"
)

type contextKey string

const (
	identityContextKey contextKey = "kellerkind.identity"
	sessionContextKey  contextKey = "kellerkind.session"
)

// CodeTwoFactorSetup is returned while a user whose role requires a second
// factor has not set one up yet.
const CodeTwoFactorSetup = "two_factor_setup_required"

// SecondFactor checks an additional login code.
type SecondFactor interface {
	Enabled(ctx context.Context, userID string) (bool, error)
	TOTPEnabled(ctx context.Context, userID string) (bool, error)
	Verify(ctx context.Context, userID, code string) (bool, error)
}

// PasskeyChecker reports whether an account has a passkey. Implemented by the
// twofactor package without making auth depend on it.
type PasskeyChecker interface {
	Count(ctx context.Context, userID string) (int, error)
	Available() bool
}

// Service ties sessions, users and HTTP concerns together.
type Service struct {
	sessions         *SessionStore
	users            UserLookup
	secure           bool
	baseURL          string
	trustProxy       bool
	secondFactor     SecondFactor
	passkeys         PasskeyChecker
	requireTwoFactor map[string]bool
	lockouts         *Lockouts
}

// NewService creates an authentication service.
func NewService(sessions *SessionStore, users UserLookup, secure bool, baseURL string, trustProxy bool) *Service {
	return &Service{sessions: sessions, users: users, secure: secure, baseURL: baseURL, trustProxy: trustProxy}
}

// Sessions returns the underlying session store.
func (s *Service) Sessions() *SessionStore { return s.sessions }

// SetLockouts enables the per-account and per-IP lockout.
func (s *Service) SetLockouts(l *Lockouts) { s.lockouts = l }

// Lockouts returns the lockout store.
func (s *Service) Lockouts() *Lockouts { return s.lockouts }

// SetSecondFactor enables the second login step.
func (s *Service) SetSecondFactor(f SecondFactor) { s.secondFactor = f }

// SetPasskeyChecker makes passkeys visible in identity responses.
func (s *Service) SetPasskeyChecker(p PasskeyChecker) { s.passkeys = p }

// RequireTwoFactor makes a second factor mandatory for the given roles.
func (s *Service) RequireTwoFactor(roles []string) {
	s.requireTwoFactor = make(map[string]bool, len(roles))
	for _, role := range roles {
		s.requireTwoFactor[role] = true
	}
}

// IdentityFrom returns the authenticated identity stored in the context.
func IdentityFrom(ctx context.Context) (Identity, bool) {
	identity, ok := ctx.Value(identityContextKey).(Identity)
	return identity, ok
}

// SessionFrom returns the session of the request.
func SessionFrom(ctx context.Context) (Session, bool) {
	session, ok := ctx.Value(sessionContextKey).(Session)
	return session, ok
}

// Authenticate resolves the session cookie and attaches the identity to the
// request context. It never rejects a request on its own.
func (s *Service) Authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		identity, session, err := s.identityFromRequest(r)
		if err == nil {
			ctx := context.WithValue(r.Context(), sessionContextKey, session)
			r = r.WithContext(context.WithValue(ctx, identityContextKey, identity))
		}
		next.ServeHTTP(w, r)
	})
}

// RequireAuth rejects requests without a valid session. Users who still have
// to set up a mandatory second factor only reach /api/me* and logout.
func (s *Service) RequireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		identity, ok := IdentityFrom(r.Context())
		if !ok {
			httpx.Unauthorized(w)
			return
		}
		if identity.TwoFactorSetupRequired && !accountPath(r.URL.Path) {
			httpx.WriteError(w, http.StatusForbidden, CodeTwoFactorSetup, "Set up two-factor login to continue.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func accountPath(path string) bool {
	return path == "/api/logout" || path == "/api/me" || strings.HasPrefix(path, "/api/me/")
}

// RequirePermission rejects requests whose identity lacks the given permission.
func (s *Service) RequirePermission(permission string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			identity, ok := IdentityFrom(r.Context())
			if !ok {
				httpx.Unauthorized(w)
				return
			}
			if !identity.HasPermission(permission) {
				httpx.Forbidden(w)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// CSRF verifies the Origin of state changing requests. Combined with
// SameSite cookies this protects against cross-site request forgery.
func (s *Service) CSRF(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions, http.MethodTrace:
			next.ServeHTTP(w, r)
			return
		}
		origin := r.Header.Get("Origin")
		if origin == "" {
			origin = r.Header.Get("Referer")
		}
		if origin == "" {
			// Non-browser clients do not send either header.
			next.ServeHTTP(w, r)
			return
		}
		if !s.originAllowed(origin) {
			httpx.WriteError(w, http.StatusForbidden, httpx.CodeForbidden, "Cross-site request blocked.")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Service) originAllowed(origin string) bool {
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Host == "" {
		return false
	}
	return strings.EqualFold(parsed.Scheme+"://"+parsed.Host, s.baseURL)
}

func (s *Service) identityFromRequest(r *http.Request) (Identity, Session, error) {
	token, err := requestToken(r, s.cookieName())
	if err != nil {
		return Identity{}, Session{}, ErrSessionNotFound
	}
	session, err := s.sessions.Get(r.Context(), token)
	if err != nil {
		return Identity{}, Session{}, err
	}
	identity, err := s.users.IdentityByID(r.Context(), session.UserID)
	if err != nil {
		return Identity{}, Session{}, err
	}
	if !identity.Active {
		return Identity{}, Session{}, ErrInvalidCredentials
	}
	if identity.TwoFactorSetupRequired, err = s.twoFactorMissing(r.Context(), identity); err != nil {
		return Identity{}, Session{}, err
	}
	return identity, session, nil
}

func (s *Service) twoFactorMissing(ctx context.Context, identity Identity) (bool, error) {
	if !s.requireTwoFactor[identity.Role] || s.secondFactor == nil {
		return false, nil
	}
	enabled, err := s.secondFactor.Enabled(ctx, identity.ID)
	return !enabled, err
}

// secondStepRequired reports whether a password alone is not enough to sign in.
func (s *Service) secondStepRequired(ctx context.Context, identity Identity) (bool, error) {
	if s.secondFactor == nil {
		return false, nil
	}
	totp, err := s.secondFactor.TOTPEnabled(ctx, identity.ID)
	if err != nil || totp {
		return totp, err
	}
	// The only second step after a password is TOTP. A passkey is a full
	// login by itself and is never a second step; a role that requires a
	// second factor still cannot sign in with a password alone.
	return s.requireTwoFactor[identity.Role], nil
}

// TwoFactorSetupRequired reports whether the identity must enrol a second
// factor before it may use the rest of the app.
func (s *Service) TwoFactorSetupRequired(ctx context.Context, identity Identity) (bool, error) {
	return s.twoFactorMissing(ctx, identity)
}

// SecondFactorEnabled reports whether the user has a second sign-in step.
func (s *Service) SecondFactorEnabled(ctx context.Context, userID string) (bool, error) {
	identity, err := s.users.IdentityByID(ctx, userID)
	if err != nil {
		return false, err
	}
	return s.secondStepRequired(ctx, identity)
}

// StartSession signs the user in on this device.
func (s *Service) StartSession(w http.ResponseWriter, r *http.Request, userID string) error {
	return s.startSession(w, r, userID, time.Time{})
}

func (s *Service) startSession(w http.ResponseWriter, r *http.Request, userID string, signedIn time.Time) error {
	session, err := s.sessions.create(r.Context(), userID, r.UserAgent(), signedIn)
	if err != nil {
		return err
	}
	http.SetCookie(w, s.cookie(session.ID, session.ExpiresAt))
	return nil
}

// RenewSession ends every session of the signed-in user and starts a fresh
// one for this device, keeping the original sign-in time.
func (s *Service) RenewSession(w http.ResponseWriter, r *http.Request) error {
	identity, ok := IdentityFrom(r.Context())
	if !ok {
		return ErrSessionNotFound
	}
	if err := s.sessions.DeleteByUser(r.Context(), identity.ID); err != nil {
		return err
	}
	session, _ := SessionFrom(r.Context())
	return s.startSession(w, r, identity.ID, session.CreatedAt)
}

// EndSessions signs a user out everywhere.
func (s *Service) EndSessions(ctx context.Context, userID string) error {
	return s.sessions.DeleteByUser(ctx, userID)
}

func (s *Service) cookieName() string {
	if s.secure {
		return SecureSessionCookieName
	}
	return SessionCookieName
}

// CookieName returns the session cookie name for this service.
func (s *Service) CookieName() string { return s.cookieName() }

func (s *Service) cookie(value string, expires time.Time) *http.Cookie {
	cookie := &http.Cookie{
		Name: s.cookieName(), Value: value, Path: "/", Expires: expires,
		MaxAge: int(time.Until(expires).Seconds()), HttpOnly: true,
		Secure: s.secure, SameSite: http.SameSiteLaxMode,
	}
	if value == "" {
		cookie.MaxAge = -1
	}
	return cookie
}

// ClearSessionCookie removes the session cookie from the browser.
func (s *Service) ClearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, s.cookie("", time.Unix(0, 0)))
}

func (s *Service) authenticateCredentials(ctx context.Context, username, password string) (Identity, error) {
	identity, err := s.users.IdentityByUsername(ctx, username)
	if err != nil {
		if errors.Is(err, ErrUserNotFound) {
			_, _ = HashPassword(password)
			return Identity{}, ErrInvalidCredentials
		}
		return Identity{}, err
	}
	if !identity.Active || identity.PasswordHash == "" {
		_, _ = HashPassword(password)
		return Identity{}, ErrInvalidCredentials
	}
	ok, err := VerifyPassword(password, identity.PasswordHash)
	if err != nil || !ok {
		return Identity{}, ErrInvalidCredentials
	}
	return identity, nil
}

// requestToken returns the session token of a request: the session cookie for
// the browser, or a bearer token from a CLI or MCP client (ADR 0027). A request
// with a bearer header never falls back to the cookie.
func requestToken(r *http.Request, cookieName string) (string, error) {
	if header := r.Header.Get("Authorization"); header != "" {
		token, ok := strings.CutPrefix(header, "Bearer ")
		if !ok || token == "" {
			return "", ErrSessionNotFound
		}
		return token, nil
	}
	cookie, err := r.Cookie(cookieName)
	if err != nil || cookie.Value == "" {
		return "", ErrSessionNotFound
	}
	return cookie.Value, nil
}
