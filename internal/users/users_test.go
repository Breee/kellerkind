package users

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/Breee/kellerkind/internal/auth"
)

func testStore(t *testing.T) *Store {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "users.db"))
	if err != nil {
		t.Fatal(err)
	}
	for _, ddl := range []string{
		`CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE,
			display_name TEXT NOT NULL, role TEXT NOT NULL, password_hash TEXT, active INTEGER NOT NULL DEFAULT 1,
			locale TEXT NOT NULL DEFAULT 'de', user_handle TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
		`CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user_agent TEXT NOT NULL,
			expires_at TEXT NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL)`,
		`CREATE TABLE setup_tokens (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL,
			created_at TEXT NOT NULL, consumed_at TEXT)`,
		`CREATE TABLE totp (user_id TEXT PRIMARY KEY, secret_enc TEXT NOT NULL, confirmed_at TEXT NOT NULL,
			last_step INTEGER NOT NULL, created_at TEXT NOT NULL)`,
	} {
		if _, err := db.Exec(ddl); err != nil {
			t.Fatal(err)
		}
	}
	return NewStore(db)
}

func TestCreateAndLookup(t *testing.T) {
	store := testStore(t)
	ctx := context.Background()
	user, err := store.Create(ctx, CreateParams{Username: "  Alice.B  ", Role: auth.RoleAdmin, DisplayName: "Alice"})
	if err != nil {
		t.Fatal(err)
	}
	if user.Username != "alice.b" || user.DisplayName != "Alice" || user.PasswordHash != "" {
		t.Fatalf("created user: %+v", user)
	}
	found, err := store.GetByUsername(ctx, "ALICE.B")
	if err != nil || found.ID != user.ID {
		t.Fatalf("case-insensitive lookup: %+v %v", found, err)
	}
	if _, err := store.Create(ctx, CreateParams{Username: "alice.b", Role: auth.RoleMember}); !errors.Is(err, ErrUsernameTaken) {
		t.Fatalf("duplicate accepted: %v", err)
	}
	all, err := store.List(ctx)
	if err != nil || len(all) != 1 {
		t.Fatalf("list: %d %v", len(all), err)
	}
}

func TestUsernameRules(t *testing.T) {
	for _, name := range []string{"ab", "A B", "üser", "name-with-a-very-long-identifier-x"} {
		if ValidUsername(name) {
			t.Fatalf("%q should be rejected", name)
		}
	}
	for _, name := range []string{"abc", "alice.b", "user_1", "user-2"} {
		if !ValidUsername(name) {
			t.Fatalf("%q should be accepted", name)
		}
	}
}

func TestCreateRejectsInvalidRole(t *testing.T) {
	store := testStore(t)
	if _, err := store.Create(context.Background(), CreateParams{Username: "alice", Role: "guest"}); err == nil {
		t.Fatal("guest role accepted")
	}
}

func TestMemberLimit(t *testing.T) {
	store := testStore(t)
	ctx := context.Background()
	for i := 0; i < MaxMembers; i++ {
		if _, err := store.Create(ctx, CreateParams{Username: fmt.Sprintf("member%02d", i), Role: auth.RoleMember}); err != nil {
			t.Fatalf("member %d: %v", i, err)
		}
	}
	if _, err := store.Create(ctx, CreateParams{Username: "onemore", Role: auth.RoleMember}); !errors.Is(err, ErrMemberLimit) {
		t.Fatalf("want member limit, got %v", err)
	}
	if _, err := store.Create(ctx, CreateParams{Username: "anotheradmin", Role: auth.RoleAdmin}); err != nil {
		t.Fatalf("admin should not count toward member limit: %v", err)
	}
}

func TestSetupTokenOneTime(t *testing.T) {
	store := testStore(t)
	ctx := context.Background()
	user, err := store.Create(ctx, CreateParams{Username: "alice", Role: auth.RoleMember})
	if err != nil {
		t.Fatal(err)
	}
	token, err := store.CreateSetupToken(ctx, user.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(token) < 40 {
		t.Fatalf("token too short: %d", len(token))
	}
	info, err := store.SetupUser(ctx, token)
	if err != nil || info.ID != user.ID {
		t.Fatalf("setup user: %+v %v", info, err)
	}
	if _, err := store.RedeemSetupToken(ctx, token, "correct-horse-battery"); err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetupUser(ctx, token); !errors.Is(err, ErrNotFound) {
		t.Fatalf("token reused: %v", err)
	}
	if _, err := store.RedeemSetupToken(ctx, token, "correct-horse-battery"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("redeem reused: %v", err)
	}
	updated, _ := store.GetByID(ctx, user.ID)
	ok, err := auth.VerifyPassword("correct-horse-battery", updated.PasswordHash)
	if err != nil || !ok {
		t.Fatalf("password not set: %v %v", ok, err)
	}
}

func TestSetupTokenExpires(t *testing.T) {
	store := testStore(t)
	ctx := context.Background()
	user, err := store.Create(ctx, CreateParams{Username: "alice", Role: auth.RoleMember})
	if err != nil {
		t.Fatal(err)
	}
	token, err := store.CreateSetupToken(ctx, user.ID)
	if err != nil {
		t.Fatal(err)
	}
	db := store.db
	past := time.Now().UTC().Add(-time.Minute).Format(time.RFC3339)
	if _, err := db.ExecContext(ctx, "UPDATE setup_tokens SET expires_at = ?", past); err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetupUser(ctx, token); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expired token accepted: %v", err)
	}
}

func TestNewSetupLinkKillsOld(t *testing.T) {
	store := testStore(t)
	ctx := context.Background()
	user, err := store.Create(ctx, CreateParams{Username: "alice", Role: auth.RoleMember})
	if err != nil {
		t.Fatal(err)
	}
	old, err := store.CreateSetupToken(ctx, user.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.CreateSetupToken(ctx, user.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetupUser(ctx, old); !errors.Is(err, ErrNotFound) {
		t.Fatalf("old token still valid: %v", err)
	}
}

func TestRedeemEndsSessions(t *testing.T) {
	store := testStore(t)
	ctx := context.Background()
	user, err := store.Create(ctx, CreateParams{Username: "alice", Role: auth.RoleMember})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Format(time.RFC3339)
	store.db.ExecContext(ctx, `INSERT INTO sessions (id, user_id, user_agent, expires_at, created_at, last_seen_at)
		VALUES (?, ?, ?, ?, ?, ?)`, "session-key", user.ID, "phone", now, now, now)
	token, err := store.CreateSetupToken(ctx, user.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.RedeemSetupToken(ctx, token, "correct-horse-battery"); err != nil {
		t.Fatal(err)
	}
	var n int
	store.db.QueryRowContext(ctx, "SELECT COUNT(*) FROM sessions WHERE user_id = ?", user.ID).Scan(&n)
	if n != 0 {
		t.Fatalf("sessions survived setup: %d", n)
	}
}

func TestAdminCounts(t *testing.T) {
	store := testStore(t)
	ctx := context.Background()
	store.Create(ctx, CreateParams{Username: "admin1", Role: auth.RoleAdmin})
	store.Create(ctx, CreateParams{Username: "admin2", Role: auth.RoleAdmin})
	store.Create(ctx, CreateParams{Username: "member1", Role: auth.RoleMember})
	admins, err := store.AdminCount(ctx)
	if err != nil || admins != 2 {
		t.Fatalf("admins: %d %v", admins, err)
	}
	user, _ := store.GetByUsername(ctx, "admin2")
	store.SetActive(ctx, user.ID, false)
	active, _ := store.ActiveAdmins(ctx)
	if active != 1 {
		t.Fatalf("active admins: %d", active)
	}
}

func TestStoreKeepsLastAdmin(t *testing.T) {
	store := testStore(t)
	ctx := context.Background()
	admin, _ := store.Create(ctx, CreateParams{Username: "admin1", Role: auth.RoleAdmin})
	if err := store.SetActive(ctx, admin.ID, false); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("deactivate: %v", err)
	}
	if err := store.SetRole(ctx, admin.ID, auth.RoleMember); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("demote: %v", err)
	}
	if err := store.Delete(ctx, admin.ID); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("delete: %v", err)
	}
	if err := store.Delete(ctx, "missing"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing: %v", err)
	}
	other, _ := store.Create(ctx, CreateParams{Username: "admin2", Role: auth.RoleAdmin})
	if err := store.SetActive(ctx, admin.ID, false); err != nil {
		t.Fatalf("deactivate with second admin: %v", err)
	}
	if err := store.SetActive(ctx, other.ID, false); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("deactivate last active: %v", err)
	}
	if err := store.SetRole(ctx, admin.ID, auth.RoleMember); err != nil {
		t.Fatalf("demote with second admin: %v", err)
	}
	third, _ := store.Create(ctx, CreateParams{Username: "admin3", Role: auth.RoleAdmin})
	if err := store.Delete(ctx, third.ID); err != nil {
		t.Fatalf("delete with second admin: %v", err)
	}
	if err := store.SetRole(ctx, other.ID, auth.RoleMember); !errors.Is(err, ErrLastAdmin) {
		t.Fatalf("demote last admin: %v", err)
	}
}
