package inventory

import "testing"

func TestNormalizeCompartments(t *testing.T) {
	got, err := normalizeCompartments(` ["Fach 1", " Schublade "] `)
	if err != nil || got != `["Fach 1","Schublade"]` {
		t.Fatalf("got %q, %v", got, err)
	}
	if got, _ := normalizeCompartments(""); got != "[]" {
		t.Fatalf("empty should be [], got %q", got)
	}
	if _, err := normalizeCompartments(`["A","A"]`); err == nil {
		t.Fatal("duplicates must be refused")
	}
	if _, err := normalizeCompartments(`["", "B"]`); err == nil {
		t.Fatal("empty names must be refused")
	}
	long := `["`
	for i := 0; i < 13; i++ {
		if i > 0 {
			long += `","`
		}
		long += string(rune('a' + i))
	}
	long += `"]`
	if _, err := normalizeCompartments(long); err == nil {
		t.Fatal("more than 12 must be refused")
	}
	if _, err := normalizeCompartments(`not json`); err == nil {
		t.Fatal("non-JSON must be refused")
	}
}
