package sealed

import (
	"strings"
	"testing"
)

func TestSealOpen(t *testing.T) {
	box, err := New(strings.Repeat("k", MinKeyLength+8))
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := box.Seal("JBSWY3DPEHPK3PXP")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(sealed, "enc:v1:") || strings.Contains(sealed, "JBSWY3") {
		t.Fatalf("not sealed: %q", sealed)
	}
	opened, err := box.Open(sealed)
	if err != nil || opened != "JBSWY3DPEHPK3PXP" {
		t.Fatalf("open: %q %v", opened, err)
	}
	if empty, err := box.Seal(""); err != nil || empty != "" {
		t.Fatalf("empty: %q %v", empty, err)
	}
}

func TestWrongKey(t *testing.T) {
	first, _ := New(strings.Repeat("a", MinKeyLength))
	second, _ := New(strings.Repeat("b", MinKeyLength))
	sealed, err := first.Seal("secret")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := second.Open(sealed); err != ErrKey {
		t.Fatalf("wrong key: %v", err)
	}
}

func TestShortKey(t *testing.T) {
	if _, err := New("short"); err == nil {
		t.Fatal("short data key accepted")
	}
}
