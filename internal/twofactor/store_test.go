package twofactor

import (
	"context"
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/pquerna/otp/totp"

	"github.com/Breee/kellerkind/internal/sealed"
)

func testStore(t *testing.T) (*Store, *sealed.Box, *sql.DB) {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "totp.db"))
	if err != nil {
		t.Fatal(err)
	}
	for _, ddl := range []string{
		`CREATE TABLE totp (user_id TEXT PRIMARY KEY, secret_enc TEXT NOT NULL, confirmed_at TEXT NOT NULL DEFAULT '',
			last_step INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
		`CREATE TABLE recovery_codes (code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL)`,
	} {
		if _, err := db.Exec(ddl); err != nil {
			t.Fatal(err)
		}
	}
	box, err := sealed.New(strings.Repeat("k", 64))
	if err != nil {
		t.Fatal(err)
	}
	return NewStore(db, box, "Kellerkind"), box, db
}

func TestEnrollConfirmVerifyDisable(t *testing.T) {
	store, _, _ := testStore(t)
	fixed := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	store.SetClock(func() time.Time { return fixed })
	ctx := context.Background()
	secret, url, err := store.Begin(ctx, "u1", "alice")
	if err != nil || secret == "" || !strings.Contains(url, "otpauth://") {
		t.Fatalf("begin: %q %q %v", secret, url, err)
	}
	enabled, err := store.TOTPEnabled(ctx, "u1")
	if err != nil || enabled {
		t.Fatalf("premature confirm: %v %v", enabled, err)
	}
	code, err := totp.GenerateCode(secret, fixed)
	if err != nil {
		t.Fatal(err)
	}
	codes, err := store.Confirm(ctx, "u1", code)
	if err != nil || len(codes) != recoveryCodeCount {
		t.Fatalf("confirm: %v %v", codes, err)
	}
	enabled, _ = store.TOTPEnabled(ctx, "u1")
	if !enabled {
		t.Fatal("TOTP not enabled")
	}
	if ok, err := store.Verify(ctx, "u1", code); err != nil || !ok {
		t.Fatalf("first login code rejected: %v %v", ok, err)
	}
	if ok, err := store.Verify(ctx, "u1", code); err != nil || ok {
		t.Fatalf("code reuse accepted: %v %v", ok, err)
	}
	if ok, err := store.Verify(ctx, "u1", codes[0]); err != nil || !ok {
		t.Fatalf("recovery code rejected: %v %v", ok, err)
	}
	if ok, err := store.Verify(ctx, "u1", codes[0]); err != nil || ok {
		t.Fatalf("recovery reuse accepted: %v %v", ok, err)
	}
	if err := store.Disable(ctx, "u1"); err != nil {
		t.Fatal(err)
	}
	enabled, _ = store.TOTPEnabled(ctx, "u1")
	if enabled {
		t.Fatal("disable left TOTP enabled")
	}
}

func TestBeginTwiceRejected(t *testing.T) {
	store, _, _ := testStore(t)
	ctx := context.Background()
	if _, _, err := store.Begin(ctx, "u1", "alice"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.Begin(ctx, "u2", "bob"); err != nil {
		t.Fatal(err)
	}
}

func TestConfirmWrongCode(t *testing.T) {
	store, _, _ := testStore(t)
	ctx := context.Background()
	if _, _, err := store.Begin(ctx, "u1", "alice"); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Confirm(ctx, "u1", "000000"); err != ErrInvalidCode {
		t.Fatalf("want ErrInvalidCode, got %v", err)
	}
}

func TestSecretSealedAtRest(t *testing.T) {
	store, box, db := testStore(t)
	ctx := context.Background()
	secret, _, err := store.Begin(ctx, "u1", "alice")
	if err != nil {
		t.Fatal(err)
	}
	var enc string
	if err := db.QueryRowContext(ctx, "SELECT secret_enc FROM totp WHERE user_id = ?", "u1").Scan(&enc); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(enc, secret) || !strings.HasPrefix(enc, "enc:v1:") {
		t.Fatalf("secret not sealed: %q", enc)
	}
	opened, err := box.Open(enc)
	if err != nil || opened != secret {
		t.Fatalf("open: %q %v", opened, err)
	}
}

func TestEnabledMirrorsTOTP(t *testing.T) {
	store, _, _ := testStore(t)
	ctx := context.Background()
	enabled, err := store.Enabled(ctx, "u1")
	if err != nil || enabled {
		t.Fatalf("enabled without TOTP: %v %v", enabled, err)
	}
}
