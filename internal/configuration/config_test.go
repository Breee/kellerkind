package configuration

import (
	"strings"
	"testing"
)

func cleanEnv(t *testing.T) {
	t.Helper()
	for _, key := range []string{
		"LISTEN", "DATA_DIR", "BASE_URL", "SESSION_SECRET", "DATA_KEY", "DEFAULT_LOCALE",
		"SESSION_MAX_AGE", "SESSION_IDLE_TIMEOUT", "REQUIRE_TWO_FACTOR", "TRUST_PROXY_HEADERS", "BOOTSTRAP_ADMIN",
	} {
		t.Setenv(key, "")
	}
	t.Setenv("SESSION_SECRET", "0123456789abcdef")
	t.Setenv("DATA_KEY", strings.Repeat("d", 64))
}

func TestLoadDefaults(t *testing.T) {
	cleanEnv(t)
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ListenAddress != ":8080" || cfg.DataDir != "./data" || cfg.DefaultLocale != "de" {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}
	if cfg.DatabasePath != "./data/kellerkind.db" || cfg.PhotosDir != "./data/photos" {
		t.Fatalf("unexpected paths: %+v", cfg)
	}
	maxAge, idle, err := cfg.Auth.Timeouts()
	if err != nil || maxAge.Hours() != 2160 || idle.Hours() != 720 {
		t.Fatalf("session lifetimes: %v %v %v", maxAge, idle, err)
	}
	if cfg.SecureCookies() || cfg.Origin() != "http://localhost:8080" {
		t.Fatalf("unexpected cookie/origin: %v %q", cfg.SecureCookies(), cfg.Origin())
	}
}

func TestLoadEnvOverrides(t *testing.T) {
	cleanEnv(t)
	t.Setenv("LISTEN", ":9001")
	t.Setenv("DATA_DIR", "/tmp/kellerkind-test")
	t.Setenv("BASE_URL", "https://example.org")
	t.Setenv("DEFAULT_LOCALE", "en")
	t.Setenv("SESSION_MAX_AGE", "48h")
	t.Setenv("SESSION_IDLE_TIMEOUT", "12h")
	t.Setenv("REQUIRE_TWO_FACTOR", "admin, member")
	t.Setenv("TRUST_PROXY_HEADERS", "true")
	t.Setenv("BOOTSTRAP_ADMIN", "boss")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ListenAddress != ":9001" || cfg.DataDir != "/tmp/kellerkind-test" || cfg.DefaultLocale != "en" || !cfg.TrustProxy {
		t.Fatalf("overrides not applied: %+v", cfg)
	}
	if !cfg.SecureCookies() || cfg.Origin() != "https://example.org" || cfg.BootstrapAdmin != "boss" {
		t.Fatalf("unexpected derived config: %+v", cfg)
	}
	if len(cfg.Auth.RequireTwoFactor) != 2 {
		t.Fatalf("roles: %v", cfg.Auth.RequireTwoFactor)
	}
	maxAge, idle, err := cfg.Auth.Timeouts()
	if err != nil || maxAge.Hours() != 48 || idle.Hours() != 12 {
		t.Fatalf("lifetimes: %v %v %v", maxAge, idle, err)
	}
}

func TestLoadMissingSessionSecret(t *testing.T) {
	cleanEnv(t)
	t.Setenv("SESSION_SECRET", "")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "SESSION_SECRET") {
		t.Fatalf("want SESSION_SECRET error, got %v", err)
	}
}

func TestLoadMissingDataKey(t *testing.T) {
	cleanEnv(t)
	t.Setenv("DATA_KEY", "")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "DATA_KEY") {
		t.Fatalf("want DATA_KEY error, got %v", err)
	}
}

func TestLoadShortSecrets(t *testing.T) {
	cleanEnv(t)
	t.Setenv("SESSION_SECRET", "short")
	if _, err := Load(); err == nil {
		t.Fatal("short SESSION_SECRET accepted")
	}
	cleanEnv(t)
	t.Setenv("DATA_KEY", "short")
	if _, err := Load(); err == nil {
		t.Fatal("short DATA_KEY accepted")
	}
}

func TestLoadEqualSecrets(t *testing.T) {
	cleanEnv(t)
	t.Setenv("DATA_KEY", "0123456789abcdef")
	if _, err := Load(); err == nil {
		t.Fatal("equal secrets accepted")
	}
}

func TestLoadTrailingSlashRefused(t *testing.T) {
	cleanEnv(t)
	for _, base := range []string{"http://example.org/", "https://example.org/base/"} {
		t.Setenv("BASE_URL", base)
		if _, err := Load(); err == nil || !strings.Contains(err.Error(), "slash") {
			t.Fatalf("%s: want trailing slash error, got %v", base, err)
		}
	}
}

func TestLoadInvalidValues(t *testing.T) {
	cases := []struct{ key, value, want string }{
		{"DEFAULT_LOCALE", "fr", "DEFAULT_LOCALE"},
		{"REQUIRE_TWO_FACTOR", "guest", "REQUIRE_TWO_FACTOR"},
		{"SESSION_MAX_AGE", "10s", "SESSION_MAX_AGE"},
		{"TRUST_PROXY_HEADERS", "maybe", "TRUST_PROXY_HEADERS"},
		{"BASE_URL", "example.org", "BASE_URL"},
	}
	for _, tc := range cases {
		t.Run(tc.key+"/"+tc.value, func(t *testing.T) {
			cleanEnv(t)
			t.Setenv(tc.key, tc.value)
			if _, err := Load(); err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("want %s error, got %v", tc.want, err)
			}
		})
	}
}
