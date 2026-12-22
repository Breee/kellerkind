package auth

import (
	"context"
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

func testDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "auth.db"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user_agent TEXT NOT NULL,
		expires_at TEXT NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL,
		kind TEXT NOT NULL DEFAULT 'web', name TEXT NOT NULL DEFAULT '')`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE login_attempts (key TEXT PRIMARY KEY, failures INTEGER NOT NULL,
		locked_until INTEGER NOT NULL, updated_at INTEGER NOT NULL) WITHOUT ROWID`); err != nil {
		t.Fatal(err)
	}
	return db
}

func TestPasswordHashRoundTrip(t *testing.T) {
	hash, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	ok, err := VerifyPassword("correct horse battery staple", hash)
	if err != nil || !ok {
		t.Fatalf("verify: %v %v", ok, err)
	}
	ok, err = VerifyPassword("wrong password", hash)
	if err != nil || ok {
		t.Fatalf("wrong password accepted: %v %v", ok, err)
	}
	if !strings.HasPrefix(hash, "$argon2id$v=") {
		t.Fatalf("unexpected hash format: %q", hash)
	}
}

func TestValidatePassword(t *testing.T) {
	if err := ValidatePassword("short"); err == nil {
		t.Fatal("short password accepted")
	}
	if err := ValidatePassword("1234567890"); err != nil {
		t.Fatal(err)
	}
}

func TestPermissions(t *testing.T) {
	if !RoleHasPermission(RoleAdmin, PermUserManage) || RoleHasPermission(RoleMember, PermUserManage) {
		t.Fatal("role permissions wrong")
	}
	if !RoleHasPermission(RoleMember, PermInventoryWrite) {
		t.Fatal("member must write inventory")
	}
	if IsValidRole("guest") || len(KnownRoles()) != 2 {
		t.Fatal("guest role should not exist")
	}
}

func TestSessionMaxAge(t *testing.T) {
	db := testDB(t)
	store := NewSessionStore(db)
	store.SetTimeouts(2*time.Hour, time.Hour)
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	store.SetClock(func() time.Time { return start })
	session, err := store.Create(context.Background(), "user-1", "agent")
	if err != nil {
		t.Fatal(err)
	}
	if session.ExpiresAt.Sub(start) != 2*time.Hour {
		t.Fatalf("max age: %v", session.ExpiresAt)
	}
	store.SetClock(func() time.Time { return start.Add(2*time.Hour + time.Second) })
	if _, err := store.Get(context.Background(), session.ID); err != ErrSessionNotFound {
		t.Fatalf("want expired session, got %v", err)
	}
}

func TestSessionIdleTimeout(t *testing.T) {
	db := testDB(t)
	store := NewSessionStore(db)
	store.SetTimeouts(24*time.Hour, 2*time.Hour)
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	store.SetClock(func() time.Time { return start })
	session, err := store.Create(context.Background(), "user-1", "agent")
	if err != nil {
		t.Fatal(err)
	}
	store.SetClock(func() time.Time { return start.Add(2*time.Hour + time.Second) })
	if _, err := store.Get(context.Background(), session.ID); err != ErrSessionNotFound {
		t.Fatalf("want idle session gone, got %v", err)
	}
}

func TestSessionListAndRevoke(t *testing.T) {
	db := testDB(t)
	store := NewSessionStore(db)
	ctx := context.Background()
	first, err := store.Create(ctx, "user-1", "phone")
	if err != nil {
		t.Fatal(err)
	}
	second, err := store.Create(ctx, "user-1", "laptop")
	if err != nil {
		t.Fatal(err)
	}
	other, err := store.Create(ctx, "user-2", "tablet")
	if err != nil {
		t.Fatal(err)
	}
	list, err := store.List(ctx, "user-1")
	if err != nil || len(list) != 2 {
		t.Fatalf("list: %d %v", len(list), err)
	}
	if err := store.DeleteOthers(ctx, "user-1", first.Key); err != nil {
		t.Fatal(err)
	}
	list, _ = store.List(ctx, "user-1")
	if len(list) != 1 || list[0].Key != first.Key {
		t.Fatalf("revoke others: %+v", list)
	}
	if err := store.DeleteKey(ctx, "user-1", first.Key); err != nil {
		t.Fatal(err)
	}
	list, _ = store.List(ctx, "user-1")
	if len(list) != 0 {
		t.Fatalf("revoke one: %+v", list)
	}
	if _, err := store.Get(ctx, other.ID); err != nil {
		t.Fatalf("other user session lost: %v", err)
	}
	if _, err := store.Get(ctx, second.ID); err != ErrSessionNotFound {
		t.Fatalf("revoked session still live: %v", err)
	}
}

func TestLockoutAfterTenFailures(t *testing.T) {
	db := testDB(t)
	lockouts := NewLockouts(db)
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	lockouts.SetClock(func() time.Time { return start })
	ctx := context.Background()
	key := UserKey("Some.User")
	for i := 1; i < LockoutFailures; i++ {
		lock, err := lockouts.Fail(ctx, key)
		if err != nil || lock != 0 {
			t.Fatalf("failure %d: lock %v err %v", i, lock, err)
		}
	}
	lock, err := lockouts.Fail(ctx, key)
	if err != nil || lock != LockoutWindow {
		t.Fatalf("final failure: lock %v err %v", lock, err)
	}
	wait, err := lockouts.Locked(ctx, key)
	if err != nil || wait != LockoutWindow {
		t.Fatalf("locked: %v %v", wait, err)
	}
	lockouts.SetClock(func() time.Time { return start.Add(LockoutWindow + time.Second) })
	wait, err = lockouts.Locked(ctx, key)
	if err != nil || wait != 0 {
		t.Fatalf("still locked: %v %v", wait, err)
	}
	if err := lockouts.Reset(ctx, key); err != nil {
		t.Fatal(err)
	}
	wait, _ = lockouts.Locked(ctx, key)
	if wait != 0 {
		t.Fatal("reset did not clear failures")
	}
}

func TestLockoutKeysDiffer(t *testing.T) {
	if UserKey("Alice") != UserKey("alice") {
		t.Fatal("usernames must be case-insensitive")
	}
	if UserKey("alice") == IPKey("alice") {
		t.Fatal("user and IP keys must differ")
	}
}
