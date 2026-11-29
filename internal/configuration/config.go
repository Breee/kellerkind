// Package configuration loads application configuration from the environment.
package configuration

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/Breee/kellerkind/internal/off"
	"github.com/Breee/kellerkind/internal/sealed"
)

// Config is the application configuration.
type Config struct {
	ListenAddress  string
	DataDir        string
	DatabasePath   string
	PhotosDir      string
	BaseURL        string
	OFFBaseURL     string
	SessionSecret  string
	DataKey        string
	DefaultLocale  string
	BootstrapAdmin string
	Auth           AuthConfig
	TrustProxy     bool
}

// AuthConfig holds session lifetimes and the roles that must use a second factor.
type AuthConfig struct {
	RequireTwoFactor   []string
	SessionMaxAge      string
	SessionIdleTimeout string
}

// Timeouts returns the configured session lifetimes.
func (a AuthConfig) Timeouts() (maxAge, idle time.Duration, err error) {
	parse := func(name, value string, fallback time.Duration) (time.Duration, error) {
		if value == "" {
			return fallback, nil
		}
		d, parseErr := time.ParseDuration(value)
		if parseErr != nil || d < time.Minute {
			return 0, fmt.Errorf("%s must be a duration of at least one minute, like 2h", name)
		}
		return d, nil
	}
	if maxAge, err = parse("SESSION_MAX_AGE", a.SessionMaxAge, 90*24*time.Hour); err != nil {
		return 0, 0, err
	}
	idle, err = parse("SESSION_IDLE_TIMEOUT", a.SessionIdleTimeout, 30*24*time.Hour)
	return maxAge, idle, err
}

// Load reads configuration from environment variables.
func Load() (Config, error) {
	cfg := Config{
		ListenAddress:  envOr("LISTEN", ":8080"),
		DataDir:        envOr("DATA_DIR", "./data"),
		BaseURL:        envOr("BASE_URL", "http://localhost:8080"),
		OFFBaseURL:     envOr("OFF_BASE_URL", off.DefaultBaseURL),
		SessionSecret:  os.Getenv("SESSION_SECRET"),
		DataKey:        os.Getenv("DATA_KEY"),
		DefaultLocale:  envOr("DEFAULT_LOCALE", "de"),
		BootstrapAdmin: os.Getenv("BOOTSTRAP_ADMIN"),
		Auth: AuthConfig{
			SessionMaxAge:      os.Getenv("SESSION_MAX_AGE"),
			SessionIdleTimeout: os.Getenv("SESSION_IDLE_TIMEOUT"),
		},
	}
	cfg.DatabasePath = cfg.DataDir + "/kellerkind.db"
	cfg.PhotosDir = cfg.DataDir + "/photos"
	if roles := os.Getenv("REQUIRE_TWO_FACTOR"); roles != "" {
		for _, role := range strings.Split(roles, ",") {
			if role = strings.TrimSpace(role); role != "" {
				cfg.Auth.RequireTwoFactor = append(cfg.Auth.RequireTwoFactor, role)
			}
		}
	}
	if trust := os.Getenv("TRUST_PROXY_HEADERS"); trust != "" {
		value, err := strconv.ParseBool(trust)
		if err != nil {
			return Config{}, fmt.Errorf("TRUST_PROXY_HEADERS must be a boolean: %w", err)
		}
		cfg.TrustProxy = value
	}
	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

// Validate checks that the configuration is usable.
func (c Config) Validate() error {
	if len(c.SessionSecret) < 16 {
		return errors.New("SESSION_SECRET must be at least 16 characters")
	}
	if len(c.DataKey) < sealed.MinKeyLength {
		return fmt.Errorf("DATA_KEY must be at least %d characters (generate one with: openssl rand -hex 32)", sealed.MinKeyLength)
	}
	if c.DataKey == c.SessionSecret {
		return errors.New("DATA_KEY must differ from SESSION_SECRET")
	}
	if c.ListenAddress == "" {
		return errors.New("LISTEN must not be empty")
	}
	if c.DataDir == "" {
		return errors.New("DATA_DIR must not be empty")
	}
	base, err := url.Parse(c.BaseURL)
	if err != nil || base.Host == "" || (base.Scheme != "http" && base.Scheme != "https") {
		return errors.New("BASE_URL must be an absolute http or https URL")
	}
	if strings.HasSuffix(c.BaseURL, "/") {
		return errors.New("BASE_URL must not end with a slash")
	}
	offURL, err := url.Parse(c.OFFBaseURL)
	if err != nil || offURL.Host == "" || (offURL.Scheme != "http" && offURL.Scheme != "https") {
		return errors.New("OFF_BASE_URL must be an absolute http or https URL")
	}
	if c.DefaultLocale != "de" && c.DefaultLocale != "en" {
		return errors.New("DEFAULT_LOCALE must be de or en")
	}
	for _, role := range c.Auth.RequireTwoFactor {
		if role != "admin" && role != "member" {
			return fmt.Errorf("REQUIRE_TWO_FACTOR contains unknown role %q (use admin, member)", role)
		}
	}
	_, _, err = c.Auth.Timeouts()
	return err
}

// SecureCookies reports whether session cookies must be sent over HTTPS only.
func (c Config) SecureCookies() bool {
	base, err := url.Parse(c.BaseURL)
	return err == nil && base.Scheme == "https"
}

// Origin returns the configured public origin.
func (c Config) Origin() string {
	base, err := url.Parse(c.BaseURL)
	if err != nil {
		return ""
	}
	return base.Scheme + "://" + base.Host
}
