package server_test

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

// deviceLogin runs the device flow for an approved browser session and returns
// the bearer token the CLI would store.
func deviceLogin(t *testing.T, h *harness, browser *http.Client) string {
	t.Helper()
	begin := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/auth/device",
		map[string]any{"name": "test-laptop"}, nil)
	if begin.status != 200 {
		t.Fatalf("begin: %d %s", begin.status, begin.body)
	}
	deviceCode := begin.json["deviceCode"].(string)
	userCode := begin.json["userCode"].(string)
	if pending := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/auth/device/token",
		map[string]any{"deviceCode": deviceCode}, nil); pending.status != http.StatusAccepted {
		t.Fatalf("pending poll: %d %s", pending.status, pending.body)
	}
	approved := call(t, browser, http.MethodPost, h.ts.URL+"/api/auth/device/approve",
		map[string]any{"userCode": strings.ToLower(userCode)}, nil)
	if approved.status != http.StatusNoContent {
		t.Fatalf("approve: %d %s", approved.status, approved.body)
	}
	granted := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/auth/device/token",
		map[string]any{"deviceCode": deviceCode}, nil)
	if granted.status != 200 {
		t.Fatalf("token: %d %s", granted.status, granted.body)
	}
	token := granted.json["token"].(string)
	if again := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/auth/device/token",
		map[string]any{"deviceCode": deviceCode}, nil); again.status != http.StatusNotFound {
		t.Fatalf("device code must work once: %d", again.status)
	}
	return token
}

func bearer(token string) map[string]string {
	return map[string]string{"Authorization": "Bearer " + token}
}

func TestDeviceLoginAndMCP(t *testing.T) {
	h := newHarness(t, "admin", "")
	browser := h.admin(t)
	token := deviceLogin(t, h, browser)

	// The bearer token authenticates the MCP endpoint without a cookie.
	list := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/mcp",
		map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, bearer(token))
	if list.status != 200 {
		t.Fatalf("tools/list: %d %s", list.status, list.body)
	}
	tools := list.json["result"].(map[string]any)["tools"].([]any)
	names := map[string]bool{}
	for _, raw := range tools {
		names[raw.(map[string]any)["name"].(string)] = true
	}
	for _, want := range []string{"list_boxes", "list_items", "update_item"} {
		if !names[want] {
			t.Fatalf("tool %s missing from %v", want, names)
		}
	}

	// A write through MCP changes the item via the sync write path.
	boxID, itemID, clientID := newID(), newID(), newID()
	push := map[string]any{"client_id": clientID, "mutations": []any{
		mutation(1, "box", boxID, "upsert", stamp(0), map[string]any{"name": "Karton 1"}),
		mutation(2, "item", itemID, "upsert", stamp(0), map[string]any{"box_id": boxID, "name": "Milch", "quantity": 1}),
	}}
	if got := call(t, browser, http.MethodPost, h.ts.URL+"/api/sync/push", push, nil); got.status != 200 {
		t.Fatalf("seed push: %d %s", got.status, got.body)
	}
	update := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/mcp", map[string]any{
		"jsonrpc": "2.0", "id": 2, "method": "tools/call",
		"params": map[string]any{"name": "update_item", "arguments": map[string]any{"id": itemID, "quantity": 5.0, "notes": "via mcp"}},
	}, bearer(token))
	if update.status != 200 || update.json["error"] != nil {
		t.Fatalf("update_item: %d %s", update.status, update.body)
	}
	if result := update.json["result"].(map[string]any); result["isError"] == true {
		t.Fatalf("update_item failed: %s", update.body)
	}
	var qty float64
	var notes string
	h.db.QueryRow("SELECT quantity, notes FROM items WHERE id = ?", itemID).Scan(&qty, &notes)
	if qty != 5 || notes != "via mcp" {
		t.Fatalf("item not updated: quantity=%v notes=%q", qty, notes)
	}
	var actor string
	h.db.QueryRow("SELECT actor_id FROM mutations WHERE entity_id = ? ORDER BY client_seq DESC LIMIT 1", itemID).Scan(&actor)
	if actor == "" {
		t.Fatal("MCP write was not logged with an actor")
	}
}

func TestMCPRequiresAuth(t *testing.T) {
	h := newHarness(t, "admin", "")
	body := map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
	if got := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/mcp", body, nil); got.status != http.StatusUnauthorized {
		t.Fatalf("anonymous MCP: %d", got.status)
	}
	if got := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/mcp", body, bearer("not-a-token")); got.status != http.StatusUnauthorized {
		t.Fatalf("bad bearer: %d", got.status)
	}
}

func TestRevokedDeviceTokenRejected(t *testing.T) {
	h := newHarness(t, "admin", "")
	token := deviceLogin(t, h, h.admin(t))
	body := map[string]any{"jsonrpc": "2.0", "id": 1, "method": "ping"}
	if got := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/mcp", body, bearer(token)); got.status != 200 {
		t.Fatalf("ping before revoke: %d", got.status)
	}
	if got := call(t, newClient(t), http.MethodDelete, h.ts.URL+"/api/auth/device/token", nil, bearer(token)); got.status != http.StatusNoContent {
		t.Fatalf("revoke: %d %s", got.status, got.body)
	}
	if got := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/mcp", body, bearer(token)); got.status != http.StatusUnauthorized {
		t.Fatalf("revoked token still works: %d", got.status)
	}
}

func TestDeviceTokenExpires(t *testing.T) {
	h := newHarness(t, "admin", "")
	token := deviceLogin(t, h, h.admin(t))
	// Push the 24 h fixed expiry into the past; the token must stop working.
	h.db.Exec("UPDATE sessions SET expires_at = ? WHERE kind = 'device'",
		time.Now().UTC().Add(-time.Minute).Format(time.RFC3339))
	body := map[string]any{"jsonrpc": "2.0", "id": 1, "method": "ping"}
	if got := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/mcp", body, bearer(token)); got.status != http.StatusUnauthorized {
		t.Fatalf("expired device token accepted: %d", got.status)
	}
}

func TestDeviceSessionIgnoresIdleTimeout(t *testing.T) {
	h := newHarness(t, "admin", "")
	token := deviceLogin(t, h, h.admin(t))
	// Long idle, but not expired: a device session must still work (no idle timeout).
	h.db.Exec("UPDATE sessions SET last_seen_at = ? WHERE kind = 'device'",
		time.Now().UTC().Add(-60*24*time.Hour).Format(time.RFC3339))
	body := map[string]any{"jsonrpc": "2.0", "id": 1, "method": "ping"}
	if got := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/mcp", body, bearer(token)); got.status != 200 {
		t.Fatalf("idle device token rejected: %d", got.status)
	}
}

func TestBearerDoesNotFallBackToCookie(t *testing.T) {
	h := newHarness(t, "admin", "")
	browser := h.admin(t)
	body := map[string]any{"jsonrpc": "2.0", "id": 1, "method": "ping"}
	headers := map[string]string{"Authorization": "Bearer nope"}
	if got := call(t, browser, http.MethodPost, h.ts.URL+"/api/mcp", body, headers); got.status != http.StatusUnauthorized {
		t.Fatalf("bad bearer fell back to cookie: %d", got.status)
	}
}

// The CLI polls every 2 s for up to 10 min. The poll budget must cover that
// (300 polls) without tripping the 10-per-15-min login limit.
func TestDevicePollingSurvivesFullWindow(t *testing.T) {
	h := newHarness(t, "admin", "")
	begin := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/auth/device",
		map[string]any{"name": "poller"}, nil)
	deviceCode := begin.json["deviceCode"].(string)
	client := newClient(t)
	for i := 0; i < 300; i++ {
		got := call(t, client, http.MethodPost, h.ts.URL+"/api/auth/device/token",
			map[string]any{"deviceCode": deviceCode}, nil)
		if got.status != http.StatusAccepted {
			t.Fatalf("poll %d: %d %s", i, got.status, got.body)
		}
	}
}

func TestDeviceLookupShowsName(t *testing.T) {
	h := newHarness(t, "admin", "")
	browser := h.admin(t)
	begin := call(t, newClient(t), http.MethodPost, h.ts.URL+"/api/auth/device",
		map[string]any{"name": "julians-laptop"}, nil)
	userCode := begin.json["userCode"].(string)
	got := call(t, browser, http.MethodGet, h.ts.URL+"/api/auth/device?userCode="+userCode, nil, nil)
	if got.status != 200 || got.json["name"] != "julians-laptop" {
		t.Fatalf("lookup: %d %s", got.status, got.body)
	}
	if anon := call(t, newClient(t), http.MethodGet, h.ts.URL+"/api/auth/device?userCode="+userCode, nil, nil); anon.status != http.StatusUnauthorized {
		t.Fatalf("anonymous lookup must be refused: %d", anon.status)
	}
}
