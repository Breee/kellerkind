package cli

import (
	"context"
	"io"
	"testing"
)

func TestFileFallbackStoresPerServer(t *testing.T) {
	store := Store{Dir: t.TempDir()}
	// Force the file path: an unknown keyring entry is removed first.
	if err := store.Forget("https://a.example"); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Load("https://a.example"); err == nil {
		t.Fatal("expected not logged in")
	}
	data := []byte(`{"https://a.example":{"url":"https://a.example","token":"t1"}}`)
	if err := writeCredentials(store, data); err != nil {
		t.Fatal(err)
	}
	got, err := store.Load("https://a.example")
	if err != nil || got != "t1" {
		t.Fatalf("load: %q %v", got, err)
	}
	if err := store.Forget("https://a.example"); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Load("https://a.example"); err == nil {
		t.Fatal("token still present after forget")
	}
}

func TestLoginRejectsUnknownServerGracefully(t *testing.T) {
	store := Store{Dir: t.TempDir()}
	// Nothing listens on this port: Login must return an error, not hang.
	err := Login(context.Background(), "http://127.0.0.1:1", "t", io.Discard, store)
	if err == nil {
		t.Fatal("expected an error for an unreachable server")
	}
}
