package mcp

import (
	"testing"

	"github.com/Breee/kellerkind/internal/auth"
)

func TestVisibleToolsFollowPermissions(t *testing.T) {
	s := &Server{tools: []Tool{
		{Name: "read", Needs: auth.PermInventoryRead},
		{Name: "write", Needs: auth.PermInventoryWrite},
	}}
	reader := auth.Identity{Role: "viewer"}
	if got := len(s.visible(reader)); got != 0 {
		t.Fatalf("no-permission identity sees %d tools", got)
	}
	member := auth.Identity{Role: auth.RoleMember}
	if got := len(s.visible(member)); got != 2 {
		t.Fatalf("member sees %d tools, want 2", got)
	}
	if _, ok := s.find("write"); !ok {
		t.Fatal("write tool not registered")
	}
}

func TestFilterRowsKeepsLiveRowsOfKind(t *testing.T) {
	rows := []map[string]any{
		{"entity": "box", "id": "b1", "deleted_at": nil},
		{"entity": "box", "id": "b2", "deleted_at": "2026-01-01T00:00:00Z"},
		{"entity": "item", "id": "i1", "box_id": "b1", "barcode": "4006381333931", "expiry": "2026-05-01", "deleted_at": nil},
		{"entity": "item", "id": "i2", "box_id": "b2", "barcode": "", "expiry": "", "deleted_at": nil},
	}
	if got := filterRows(rows, "list_boxes", "box", nil); len(got) != 1 || got[0]["id"] != "b1" {
		t.Fatalf("boxes: %+v", got)
	}
	if got := filterRows(rows, "list_items", "item", map[string]any{"box_id": "b1"}); len(got) != 1 || got[0]["id"] != "i1" {
		t.Fatalf("items by box: %+v", got)
	}
	if got := filterRows(rows, "list_barcodes", "item", nil); len(got) != 1 {
		t.Fatalf("barcodes: %+v", got)
	}
	if got := filterRows(rows, "list_expiring", "item", nil); len(got) != 1 {
		t.Fatalf("expiring: %+v", got)
	}
}
