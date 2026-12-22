// Package server wires the HTTP routes of the application together.
package server

import (
	"context"
	"database/sql"
	"fmt"
	"github.com/Breee/kellerkind/internal/apidocs"
	"github.com/Breee/kellerkind/internal/mcp"
	"io/fs"
	"log/slog"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/configuration"
	"github.com/Breee/kellerkind/internal/httpx"
	"github.com/Breee/kellerkind/internal/inventory"
	"github.com/Breee/kellerkind/internal/middleware"
	"github.com/Breee/kellerkind/internal/off"
	"github.com/Breee/kellerkind/internal/sealed"
	"github.com/Breee/kellerkind/internal/twofactor"
	"github.com/Breee/kellerkind/internal/users"
	"github.com/Breee/kellerkind/internal/version"
	"github.com/Breee/kellerkind/web"
)

// Server holds the application dependencies.
type Server struct {
	Cfg      configuration.Config
	DB       *sql.DB
	Auth     *auth.Service
	SetupURL string
	router   http.Handler
}

// New creates a fully wired server and seeds a fresh database.
func New(cfg configuration.Config, db *sql.DB) (*Server, error) {
	box, err := sealed.New(cfg.DataKey)
	if err != nil {
		return nil, err
	}
	userStore := users.NewStore(db)
	sessionStore := auth.NewSessionStore(db)
	maxAge, idle, err := cfg.Auth.Timeouts()
	if err != nil {
		return nil, err
	}
	sessionStore.SetTimeouts(maxAge, idle)
	authService := auth.NewService(sessionStore, userStore, cfg.SecureCookies(), cfg.Origin(), cfg.TrustProxy)
	authService.RequireTwoFactor(cfg.Auth.RequireTwoFactor)
	authService.SetLockouts(auth.NewLockouts(db))
	twoFactorStore := twofactor.NewStore(db, box, "Kellerkind")
	authService.SetSecondFactor(twoFactorStore)
	passkeys, err := twofactor.NewPasskeys(db, cfg.BaseURL, "Kellerkind")
	if err != nil {
		return nil, fmt.Errorf("configure passkeys: %w", err)
	}
	twoFactorStore.SetPasskeys(passkeys)
	authService.SetPasskeyChecker(passkeys)
	userHandler := users.NewHandler(userStore, authService, cfg.BaseURL)
	twoFactorHandler := twofactor.NewHandler(twoFactorStore, authService)
	passkeyHandler := twofactor.NewPasskeyHandler(passkeys, userStore, authService, twoFactorStore, cfg.TrustProxy)
	lookupHandler := off.NewHandler(&off.Client{
		BaseURL:    cfg.OFFBaseURL,
		HTTPClient: &http.Client{},
		Cache:      off.NewSQLCache(db),
		Quota:      middleware.NewLimiter(10, time.Minute),
	})
	inventoryHandler := inventory.NewHandler(db, cfg.PhotosDir)
	deviceStore := auth.NewDeviceStore(db)
	mcpServer := mcp.New(db, inventoryHandler)

	if err := inventory.SeedSections(context.Background(), db, cfg.DefaultLocale); err != nil {
		return nil, fmt.Errorf("seed sections: %w", err)
	}
	setupURL, err := bootstrap(context.Background(), cfg, userStore)
	if err != nil {
		return nil, fmt.Errorf("bootstrap admin: %w", err)
	}

	loginLimit := middleware.RateLimit(middleware.NewStoredLimiter(db, "login", 10, 15*time.Minute), cfg.TrustProxy)
	// A device login is polled every 2 s for up to 10 min (300 polls), so polling
	// gets its own budget instead of the 10-per-15-min login limit (ADR 0027).
	// Starting a device login gets its own budget too: each CLI run needs one start.
	deviceBeginLimit := middleware.RateLimit(middleware.NewStoredLimiter(db, "device-begin", 30, 10*time.Minute), cfg.TrustProxy)
	devicePollLimit := middleware.RateLimit(middleware.NewStoredLimiter(db, "device-poll", 400, 10*time.Minute), cfg.TrustProxy)
	spa, err := spaHandler()
	if err != nil {
		return nil, err
	}
	instanceGet := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var name, locale string
		var cut int64
		if err := db.QueryRowContext(r.Context(),
			"SELECT household_name, default_locale, sync_cut FROM instance WHERE id = 1").Scan(&name, &locale, &cut); err != nil {
			httpx.Internal(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"household_name": name, "default_locale": locale, "sync_cut": cut,
		})
	})

	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.Recoverer)
	r.Use(middleware.Logging)
	r.Use(middleware.SecurityHeaders(cfg.Origin(), cfg.TrustProxy))
	r.Use(middleware.LimitBody)
	r.Use(chimiddleware.Compress(5, "text/html", "text/css", "text/javascript", "application/javascript",
		"application/json", "application/manifest+json", "image/svg+xml"))
	r.Use(authService.Authenticate)
	r.Use(authService.CSRF)

	r.Get("/api/health", func(w http.ResponseWriter, r *http.Request) {
		var locale string
		if err := db.QueryRowContext(r.Context(), "SELECT default_locale FROM instance WHERE id = 1").Scan(&locale); err != nil {
			httpx.Internal(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"ok": true, "version": version.Version, "default_locale": locale,
			"passkeys_available": passkeys.Available(),
		})
	})
	r.Get("/manifest.webmanifest", middleware.NoCache(spa))
	r.Get("/sw.js", middleware.NoCache(spa))
	r.Get("/b/{code}", spa)

	r.Route("/api", func(api chi.Router) {
		api.Use(middleware.NoStore)
		api.Use(checkClientVersion)

		api.With(loginLimit).Post("/login", authService.HandleLogin)
		api.Post("/logout", authService.HandleLogout)
		api.Get("/me", authService.HandleMe)
		api.With(loginLimit).Get("/setup/{token}", userHandler.HandleSetupInfo)
		api.With(loginLimit).Post("/setup/{token}", userHandler.HandleSetupRedeem)
		api.With(loginLimit).Post("/setup/{token}/passkey/begin", passkeyHandler.HandleSetupBegin)
		api.With(loginLimit).Post("/setup/{token}/passkey", passkeyHandler.HandleSetupFinish)
		api.With(loginLimit).Post("/passkey/begin", passkeyHandler.HandleLoginBegin)
		api.With(loginLimit).Post("/passkey", passkeyHandler.HandleLoginFinish)
		api.With(deviceBeginLimit).Post("/auth/device", deviceStore.HandleBegin(cfg.BaseURL+"/device"))
		api.With(devicePollLimit).Post("/auth/device/token", deviceStore.HandleToken)

		api.Group(func(protected chi.Router) {
			protected.Use(authService.RequireAuth)
			protected.Get("/me/sessions", authService.HandleSessions)
			protected.Delete("/me/sessions", authService.HandleEndOtherSessions)
			protected.Delete("/me/sessions/{id}", authService.HandleEndSession)
			protected.Put("/me/password", userHandler.HandleChangePassword)
			protected.Put("/me/locale", userHandler.HandleSetLocale)
			protected.Post("/me/passkey/begin", passkeyHandler.HandleAddBegin)
			protected.Post("/me/passkey", passkeyHandler.HandleAddFinish)
			protected.Get("/me/passkeys", passkeyHandler.HandleList)
			protected.Delete("/me/passkey/{id}", passkeyHandler.HandleDelete)
			protected.Post("/me/totp", twoFactorHandler.HandleBegin)
			protected.Post("/me/totp/confirm", twoFactorHandler.HandleConfirm)
			protected.Post("/me/totp/disable", twoFactorHandler.HandleDisable)
			protected.Get("/instance", instanceGet.ServeHTTP)
			protected.Get("/sync/snapshot", inventoryHandler.HandleSnapshot)
			protected.Get("/sync/pull", inventoryHandler.HandlePull)
			protected.Post("/sync/push", inventoryHandler.HandlePush)
			protected.Put("/photos/{sha256}", inventoryHandler.HandlePutPhoto)
			protected.Get("/photos/{sha256}", inventoryHandler.HandleGetPhoto)
			protected.Get("/lookup/barcode/{code}", lookupHandler.HandleLookup)
			protected.Post("/codes/batch", inventoryHandler.HandleCodesBatch)
			protected.Get("/auth/device", deviceStore.HandleLookup)
			protected.Post("/auth/device/approve", deviceStore.HandleApprove)
			protected.Delete("/auth/device/token", authService.HandleRevoke)
			protected.Post("/mcp", mcpServer.ServeHTTP)
		})

		api.Group(func(admin chi.Router) {
			admin.Use(authService.RequireAuth)
			admin.Use(authService.RequirePermission(auth.PermUserManage))
			admin.Get("/users", userHandler.HandleList)
			admin.Post("/users", userHandler.HandleCreate)
			admin.Post("/users/{id}/setup-link", userHandler.HandleSetupLink)
			admin.Put("/users/{id}/active", userHandler.HandleSetActive)
			admin.Put("/users/{id}/role", userHandler.HandleSetRole)
			admin.Delete("/users/{id}", userHandler.HandleDelete)
			admin.Post("/users/{id}/totp/reset", twoFactorHandler.HandleReset)
			admin.Put("/instance", handleInstanceUpdate(db))
		})

		api.NotFound(func(w http.ResponseWriter, _ *http.Request) {
			httpx.NotFound(w, "The requested API endpoint does not exist.")
		})
	})

	docs, err := apidocs.Handler()
	if err != nil {
		return nil, fmt.Errorf("api docs: %w", err)
	}
	r.Mount("/api/docs", docs)
	r.Get("/api/openapi.yaml", docs.ServeHTTP)
	r.NotFound(spa)
	return &Server{Cfg: cfg, DB: db, Auth: authService, SetupURL: setupURL, router: r}, nil
}

// APIRoutes lists every method and path template registered under /api.
func (s *Server) APIRoutes() []string {
	var out []string
	_ = chi.Walk(s.router.(chi.Routes), func(method, route string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		if strings.HasPrefix(route, "/api/") && !strings.HasPrefix(route, "/api/docs") && route != "/api/openapi.yaml" {
			out = append(out, method+" "+strings.TrimSuffix(route, "/"))
		}
		return nil
	})
	return out
}

// Handler returns the root HTTP handler.
func (s *Server) Handler() http.Handler { return s.router }

func bootstrap(ctx context.Context, cfg configuration.Config, store *users.Store) (string, error) {
	if cfg.BootstrapAdmin == "" {
		return "", nil
	}
	n, err := store.Count(ctx)
	if err != nil {
		return "", err
	}
	if n > 0 {
		return "", nil
	}
	user, err := store.Create(ctx, users.CreateParams{
		Username: cfg.BootstrapAdmin, Role: auth.RoleAdmin, DisplayName: cfg.BootstrapAdmin, Locale: cfg.DefaultLocale,
	})
	if err != nil {
		return "", err
	}
	token, err := store.CreateSetupToken(ctx, user.ID)
	if err != nil {
		return "", err
	}
	url := cfg.BaseURL + "/setup/" + token
	slog.Info("bootstrap admin created", "username", user.Username, "setup_url", url)
	return url, nil
}

func handleInstanceUpdate(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			HouseholdName string `json:"household_name"`
			DefaultLocale string `json:"default_locale"`
		}
		if !httpx.DecodeJSON(w, r, &req) {
			return
		}
		var name, locale string
		var cut int64
		if err := db.QueryRowContext(r.Context(),
			"SELECT household_name, default_locale, sync_cut FROM instance WHERE id = 1").Scan(&name, &locale, &cut); err != nil {
			httpx.Internal(w, err)
			return
		}
		if req.HouseholdName != "" {
			if len([]rune(req.HouseholdName)) > 80 {
				httpx.Invalid(w, "Household name must be at most 80 characters.")
				return
			}
			name = req.HouseholdName
		}
		if req.DefaultLocale != "" {
			if req.DefaultLocale != "de" && req.DefaultLocale != "en" {
				httpx.Invalid(w, "default_locale must be de or en.")
				return
			}
			locale = req.DefaultLocale
		}
		if _, err := db.ExecContext(r.Context(),
			"UPDATE instance SET household_name = ?, default_locale = ? WHERE id = 1", name, locale); err != nil {
			httpx.Internal(w, err)
			return
		}
		// sync_cut is server-managed; it is returned but never writable.
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"household_name": name, "default_locale": locale, "sync_cut": cut,
		})
	}
}

// checkClientVersion refuses clients built for a different sync API version.
// Sync routes must carry the header; health, auth and admin routes do not.
func checkClientVersion(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/sync/") {
			next.ServeHTTP(w, r)
			return
		}
		header := r.Header.Get("X-Kellerkind-Client")
		major, _, _ := strings.Cut(strings.TrimPrefix(header, "v"), ".")
		parsed, err := strconv.Atoi(major)
		if header == "" || err != nil || parsed != version.APIMajor {
			httpx.WriteError(w, http.StatusConflict, httpx.CodeAppVersion,
				fmt.Sprintf("This client needs app version %d.", version.APIMajor))
			return
		}
		next.ServeHTTP(w, r)
	})
}

// spaHandler serves the embedded single page application with index fallback.
func spaHandler() (http.HandlerFunc, error) {
	dist, err := web.DistFS()
	if err != nil {
		return nil, fmt.Errorf("embedded web assets: %w", err)
	}
	fileServer := http.FileServer(http.FS(dist))
	index, _ := fs.ReadFile(dist, "index.html")
	if len(index) == 0 {
		index = []byte(placeholderIndex)
	}
	handler := func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			httpx.WriteError(w, http.StatusMethodNotAllowed, httpx.CodeInvalid, "Method not allowed.")
			return
		}
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name != "" && name != "." {
			if file, err := dist.Open(name); err == nil {
				info, statErr := file.Stat()
				_ = file.Close()
				if statErr == nil && !info.IsDir() {
					if strings.HasPrefix(name, "assets/") {
						w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
					}
					fileServer.ServeHTTP(w, r)
					return
				}
			}
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.WriteHeader(http.StatusOK)
		if r.Method != http.MethodHead {
			_, _ = w.Write(index)
		}
	}
	return handler, nil
}

const placeholderIndex = `<!DOCTYPE html>
<html lang="de">
  <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Kellerkind</title></head>
  <body><h1>Kellerkind</h1><p>The frontend has not been built yet.</p></body>
</html>
`
