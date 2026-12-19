package inventory

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/oklog/ulid/v2"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/database"
	"github.com/Breee/kellerkind/internal/middleware"
	"github.com/Breee/kellerkind/internal/users"
)

type testHarness struct {
	h         *Handler
	db        *sql.DB
	photosDir string
}

func newHarness(t *testing.T) *testHarness {
	t.Helper()
	dir := t.TempDir()
	db, err := database.Open(filepath.Join(dir, "inventory.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(context.Background(), db); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	photos := filepath.Join(dir, "photos")
	return &testHarness{h: NewHandler(db, photos), db: db, photosDir: photos}
}

func newID() string { return ulid.Make().String() }

func mutationSeq(seq int64, entity, id, op, occurred string, payload map[string]any) Mutation {
	m := mutation(entity, id, op, occurred, payload)
	m.ClientSeq = seq
	return m
}

// pushServer wires HandlePush with a real signed-in identity, so requests
// exercise the same session-derived actor as the running server.
func (th *testHarness) pushServer(t *testing.T) (*httptest.Server, string, string) {
	t.Helper()
	ctx := context.Background()
	store := users.NewStore(th.db)
	user, err := store.Create(ctx, users.CreateParams{
		Username: "u" + strings.ToLower(newID())[:12], Role: "member",
	})
	if err != nil {
		t.Fatal(err)
	}
	sessions := auth.NewSessionStore(th.db)
	session, err := sessions.Create(ctx, user.ID, "test-agent")
	if err != nil {
		t.Fatal(err)
	}
	service := auth.NewService(sessions, store, false, "http://example.test", false)
	router := chi.NewRouter()
	router.Use(service.Authenticate)
	router.Post("/push", th.h.HandlePush)
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	return server, session.ID, user.ID
}

func (th *testHarness) postPush(t *testing.T, server *httptest.Server, cookie string, body any) response {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequest(http.MethodPost, server.URL+"/push", bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: auth.SessionCookieName, Value: cookie})
	resp, err := server.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	var got PushResponse
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatalf("push response %s: %v", data, err)
	}
	return response{status: resp.StatusCode, body: data, push: got}
}

type response struct {
	status int
	body   []byte
	push   PushResponse
}

func mutation(entity, id, op, occurred string, payload map[string]any) Mutation {
	raw, _ := json.Marshal(payload)
	return Mutation{
		ClientID: newID(), ClientSeq: 1, Entity: entity, EntityID: id, Op: op,
		Payload: raw, OccurredAt: occurred, ActorID: newID(),
	}
}

func (th *testHarness) apply(t *testing.T, m Mutation) (outcome, string) {
	t.Helper()
	tx, err := th.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback() }()
	result, reason, err := th.h.apply(context.Background(), tx, m)
	if err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	return result, reason
}

func (th *testHarness) row(t *testing.T, entity, id string) map[string]any {
	t.Helper()
	row, _, err := currentRow(context.Background(), th.db, entity, id)
	if err != nil {
		t.Fatal(err)
	}
	return row
}

func stamp(offset time.Duration) string {
	return time.Now().UTC().Add(offset).Format(time.RFC3339)
}

func TestLWWNewerWins(t *testing.T) {
	th := newHarness(t)
	id := newID()
	th.apply(t, mutation(EntitySection, id, "upsert", stamp(-time.Hour), map[string]any{"name": "Food"}))
	out, reason := th.apply(t, mutation(EntitySection, id, "upsert", stamp(0), map[string]any{"name": "Essen"}))
	if !out.applied || reason != "" {
		t.Fatalf("newer write: %+v %q", out, reason)
	}
	if got := stringAt(th.row(t, EntitySection, id), "name"); got != "Essen" {
		t.Fatalf("name: %q", got)
	}
}

func TestLWWOlderLoses(t *testing.T) {
	th := newHarness(t)
	id := newID()
	actor := newID()
	th.apply(t, mutation(EntitySection, id, "upsert", stamp(0), map[string]any{"name": "Essen"}))
	older := mutation(EntitySection, id, "upsert", stamp(-time.Hour), map[string]any{"name": "Food"})
	older.ActorID = actor
	out, reason := th.apply(t, older)
	if out.applied || reason != "lww" || out.winnerBy == "" || out.winnerAt == "" {
		t.Fatalf("older write: %+v %q", out, reason)
	}
	if got := stringAt(th.row(t, EntitySection, id), "name"); got != "Essen" {
		t.Fatalf("name changed by loser: %q", got)
	}
}

func TestClampFutureOccurredAt(t *testing.T) {
	th := newHarness(t)
	id := newID()
	out, reason := th.apply(t, mutation(EntitySection, id, "upsert", stamp(48*time.Hour), map[string]any{"name": "Future"}))
	if !out.applied || reason != "" {
		t.Fatalf("clamped write rejected: %+v %q", out, reason)
	}
	updated, err := time.Parse(time.RFC3339, stringAt(th.row(t, EntitySection, id), "updated_at"))
	if err != nil || updated.After(time.Now().UTC().Add(time.Minute)) {
		t.Fatalf("not clamped: %v %v", updated, err)
	}
}

func TestValidationRejections(t *testing.T) {
	th := newHarness(t)
	box := newID()
	th.apply(t, mutation(EntityBox, box, "upsert", stamp(-time.Hour), map[string]any{"name": "Valid parent"}))
	cases := []struct {
		name    string
		entity  string
		payload map[string]any
	}{
		{"bad code", EntityCode, map[string]any{"code": "NO--GOOD"}},
		{"bad section name", EntitySection, map[string]any{"name": ""}},
		{"bad section color", EntitySection, map[string]any{"name": "Food", "color": "red"}},
		{"bad location kind", EntityLocation, map[string]any{"name": "Keller", "kind": "unknown"}},
		{"bad item expiry", EntityItem, map[string]any{"box_id": box, "name": "Milk", "expiry": "tomorrow"}},
		{"bad barcode", EntityItem, map[string]any{"box_id": box, "name": "Milk", "barcode": "123"}},
		{"long unit", EntityItem, map[string]any{"box_id": box, "name": "Milk", "unit": strings.Repeat("x", 17)}},
		{"bad photo hash", EntityPhoto, map[string]any{"sha256": "xyz"}},
		{"unknown item type", EntityItem, map[string]any{"box_id": box, "name": "Milk", "item_type": "cheese"}},
		{"negative quantity", EntityItem, map[string]any{"box_id": box, "name": "Milk", "quantity": -1}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			out, reason := th.apply(t, mutation(tc.entity, newID(), "upsert", stamp(0), tc.payload))
			if out.applied || reason != "invalid" {
				t.Fatalf("want invalid rejection, got %+v %q", out, reason)
			}
		})
	}
}

func TestRejectedMutationHasMessageAndDoesNotBlockBatch(t *testing.T) {
	th := newHarness(t)
	server, cookie, _ := th.pushServer(t)
	client := newID()
	box := newID()
	validBox := mutationSeq(1, EntityBox, box, "upsert", stamp(0), map[string]any{"name": "Synced box"})
	invalidItem := mutationSeq(2, EntityItem, newID(), "upsert", stamp(0), map[string]any{"box_id": "bad", "name": "Local only"})
	validItem := mutationSeq(3, EntityItem, newID(), "upsert", stamp(0), map[string]any{"box_id": box, "name": "Synced item"})
	result := th.postPush(t, server, cookie, map[string]any{"client_id": client, "mutations": []Mutation{invalidItem, validBox, validItem}})
	if result.status != http.StatusOK || len(result.push.Applied) != 2 || len(result.push.Conflicts) != 1 {
		t.Fatalf("push: %d %+v", result.status, result.push)
	}
	if got := result.push.Conflicts[0]; got.ClientSeq != 2 || got.Reason != "invalid" || got.Message != "An item needs a valid box_id." {
		t.Fatalf("rejection: %+v", got)
	}
	if got := stringAt(th.row(t, EntityItem, validItem.EntityID), "name"); got != "Synced item" {
		t.Fatalf("later mutation blocked: %q", got)
	}
}

func TestDuplicateNamesRejected(t *testing.T) {
	th := newHarness(t)
	th.apply(t, mutation(EntitySection, newID(), "upsert", stamp(0), map[string]any{"name": "Food"}))
	out, reason := th.apply(t, mutation(EntitySection, newID(), "upsert", stamp(0), map[string]any{"name": "food"}))
	if out.applied || reason != "conflict" {
		t.Fatalf("duplicate section: %+v %q", out, reason)
	}
	root := newID()
	th.apply(t, mutation(EntityLocation, root, "upsert", stamp(0), map[string]any{"name": "Keller"}))
	th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(0), map[string]any{"name": "Regal", "parent_id": root}))
	out, reason = th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(0), map[string]any{"name": "regal", "parent_id": root}))
	if out.applied || reason != "conflict" {
		t.Fatalf("duplicate sibling: %+v %q", out, reason)
	}
}

func TestLocationTreeRules(t *testing.T) {
	th := newHarness(t)
	ids := []string{}
	parent := ""
	for i := 0; i < 4; i++ {
		id := newID()
		payload := map[string]any{"name": "Level" + string(rune('A'+i))}
		if parent != "" {
			payload["parent_id"] = parent
		}
		out, reason := th.apply(t, mutation(EntityLocation, id, "upsert", stamp(0), payload))
		if !out.applied || reason != "" {
			t.Fatalf("level %d: %+v %q", i, out, reason)
		}
		ids = append(ids, id)
		parent = id
	}
	out, reason := th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(0), map[string]any{"name": "TooDeep", "parent_id": parent}))
	if out.applied || reason != "conflict" {
		t.Fatalf("depth 5: %+v %q", out, reason)
	}
	out, reason = th.apply(t, mutation(EntityLocation, ids[0], "upsert", stamp(time.Second), map[string]any{"name": "Root", "parent_id": ids[3]}))
	if out.applied || reason != "conflict" {
		t.Fatalf("cycle: %+v %q", out, reason)
	}
	out, reason = th.apply(t, mutation(EntityLocation, ids[2], "delete", stamp(time.Second), nil))
	if out.applied || reason != "conflict" {
		t.Fatalf("delete with child: %+v %q", out, reason)
	}
}

func TestCodeCannotMoveToAnotherBox(t *testing.T) {
	th := newHarness(t)
	codeID, boxA, boxB := newID(), newID(), newID()
	th.apply(t, mutation(EntityCode, codeID, "upsert", stamp(0), map[string]any{"code": "0123456789", "box_id": boxA}))
	out, reason := th.apply(t, mutation(EntityCode, codeID, "upsert", stamp(time.Second), map[string]any{"code": "0123456789", "box_id": boxB}))
	if out.applied || reason != "conflict" {
		t.Fatalf("code move: %+v %q", out, reason)
	}
	if got := stringAt(th.row(t, EntityCode, codeID), "box_id"); got != boxA {
		t.Fatalf("box changed: %q", got)
	}
}

func TestBoxDeleteTombstonesAndRestoresItems(t *testing.T) {
	th := newHarness(t)
	boxID, item1, item2 := newID(), newID(), newID()
	th.apply(t, mutation(EntityBox, boxID, "upsert", stamp(-time.Hour), map[string]any{"name": "Box"}))
	th.apply(t, mutation(EntityItem, item1, "upsert", stamp(-time.Hour), map[string]any{"box_id": boxID, "name": "Milk"}))
	th.apply(t, mutation(EntityItem, item2, "upsert", stamp(-time.Hour), map[string]any{"box_id": boxID, "name": "Flour"}))
	deleted := stamp(0)
	th.apply(t, mutation(EntityBox, boxID, "delete", deleted, nil))
	for _, id := range []string{item1, item2} {
		row := th.row(t, EntityItem, id)
		if row["deleted_at"] == nil {
			t.Fatalf("item %s not tombstoned", id)
		}
		if got := stringAt(row, "deleted_at"); got != stringAt(th.row(t, EntityBox, boxID), "deleted_at") {
			t.Fatalf("item tombstone mismatch: %q", got)
		}
	}
	th.apply(t, mutation(EntityBox, boxID, "upsert", stamp(time.Second), map[string]any{"name": "Box"}))
	for _, id := range []string{item1, item2} {
		if th.row(t, EntityItem, id)["deleted_at"] != nil {
			t.Fatalf("item %s not revived", id)
		}
	}
}

func TestItemCannotReviveInsideDeletedBox(t *testing.T) {
	th := newHarness(t)
	boxID, itemID, liveBox := newID(), newID(), newID()
	th.apply(t, mutation(EntityBox, boxID, "upsert", stamp(-time.Hour), map[string]any{"name": "Gone"}))
	th.apply(t, mutation(EntityItem, itemID, "upsert", stamp(-time.Hour), map[string]any{"box_id": boxID, "name": "Candles"}))
	th.apply(t, mutation(EntityBox, boxID, "delete", stamp(0), nil))
	out, reason := th.apply(t, mutation(EntityItem, itemID, "upsert", stamp(time.Second), map[string]any{"box_id": boxID, "name": "Useless edit"}))
	if out.applied || reason != "conflict" || th.row(t, EntityItem, itemID)["deleted_at"] == nil {
		t.Fatalf("item revived in deleted box: %+v %q", out, reason)
	}
	th.apply(t, mutation(EntityBox, liveBox, "upsert", stamp(0), map[string]any{"name": "Keep"}))
	th.apply(t, mutation(EntityItem, itemID, "upsert", stamp(2*time.Second), map[string]any{"box_id": liveBox, "name": "Moved candles"}))
	if got := stringAt(th.row(t, EntityItem, itemID), "box_id"); got != liveBox || th.row(t, EntityItem, itemID)["deleted_at"] != nil {
		t.Fatalf("explicit move to live box failed: %#v", th.row(t, EntityItem, itemID))
	}
}

func TestDeleteRules(t *testing.T) {
	th := newHarness(t)
	section, location, box := newID(), newID(), newID()
	th.apply(t, mutation(EntitySection, section, "upsert", stamp(-time.Hour), map[string]any{"name": "Food"}))
	th.apply(t, mutation(EntityLocation, location, "upsert", stamp(-time.Hour), map[string]any{"name": "Keller"}))
	th.apply(t, mutation(EntityBox, box, "upsert", stamp(-time.Hour), map[string]any{
		"name": "Box", "section_id": section, "location_id": location,
	}))
	for _, tc := range []struct {
		entity, id string
	}{
		{EntitySection, section}, {EntityLocation, location},
	} {
		out, reason := th.apply(t, mutation(tc.entity, tc.id, "delete", stamp(0), nil))
		if out.applied || reason != "conflict" {
			t.Fatalf("%s delete: %+v %q", tc.entity, out, reason)
		}
	}
	item := newID()
	th.apply(t, mutation(EntityItem, item, "upsert", stamp(-time.Hour), map[string]any{"box_id": box, "name": "Milk"}))
	photo := newID()
	th.apply(t, mutation(EntityPhoto, photo, "upsert", stamp(-time.Hour), map[string]any{"sha256": strings.Repeat("a", 64)}))
	th.apply(t, mutation(EntityItem, item, "upsert", stamp(0), map[string]any{
		"box_id": box, "name": "Milk", "photo_id": photo,
	}))
	out, reason := th.apply(t, mutation(EntityPhoto, photo, "delete", stamp(time.Second), nil))
	if out.applied || reason != "conflict" {
		t.Fatalf("photo delete: %+v %q", out, reason)
	}
}

func TestPushIdempotent(t *testing.T) {
	th := newHarness(t)
	server, cookie, _ := th.pushServer(t)
	id := newID()
	body := map[string]any{
		"client_id": newID(),
		"mutations": []any{map[string]any{
			"client_seq": 7, "entity": EntityBox, "entity_id": id, "op": "upsert",
			"payload": map[string]any{"name": "Box"}, "occurred_at": stamp(0), "actor_id": newID(),
		}},
	}
	for i := 0; i < 2; i++ {
		got := th.postPush(t, server, cookie, body)
		if got.status != http.StatusOK || len(got.push.Applied) != 1 || got.push.Applied[0] != 7 || got.push.Cursor < 1 {
			t.Fatalf("push %d: %d %+v", i, got.status, got.push)
		}
	}
	var rows, logs int
	th.db.QueryRow("SELECT COUNT(*) FROM boxes WHERE id = ?", id).Scan(&rows)
	th.db.QueryRow("SELECT COUNT(*) FROM mutations").Scan(&logs)
	if rows != 1 || logs != 1 {
		t.Fatalf("duplicate write: rows=%d logs=%d", rows, logs)
	}
}

func TestSeedSections(t *testing.T) {
	th := newHarness(t)
	ctx := context.Background()
	if err := SeedSections(ctx, th.db, "de"); err != nil {
		t.Fatal(err)
	}
	rows, err := th.db.Query("SELECT name FROM sections ORDER BY sort")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	names := []string{}
	for rows.Next() {
		var name string
		rows.Scan(&name)
		names = append(names, name)
	}
	if strings.Join(names, ",") != "Essen,Tiefkühltruhe,Kleidung,Camping" {
		t.Fatalf("seeded: %v", names)
	}
	var actor string
	th.db.QueryRow("SELECT updated_by FROM sections LIMIT 1").Scan(&actor)
	if actor != SystemActorID {
		t.Fatalf("seed actor: %q", actor)
	}
	// A second call with a different locale must not rename anything.
	if err := SeedSections(ctx, th.db, "en"); err != nil {
		t.Fatal(err)
	}
	if _, err := th.db.Exec("DELETE FROM sections"); err != nil {
		t.Fatal(err)
	}
	if err := SeedSections(ctx, th.db, "de"); err != nil {
		t.Fatal(err)
	}
	var n int
	th.db.QueryRow("SELECT COUNT(*) FROM sections").Scan(&n)
	if n != 0 {
		t.Fatalf("sections re-seeded after deletion: %d", n)
	}
}

func TestCodesBatch(t *testing.T) {
	th := newHarness(t)
	router := chi.NewRouter()
	router.Post("/codes", th.h.HandleCodesBatch)
	server := httptest.NewServer(router)
	defer server.Close()
	raw, _ := json.Marshal(map[string]int{"count": 12})
	resp, err := server.Client().Post(server.URL+"/codes", "application/json", bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Codes []string `json:"codes"`
	}
	json.NewDecoder(resp.Body).Decode(&got)
	resp.Body.Close()
	if resp.StatusCode != http.StatusCreated || len(got.Codes) != 12 {
		t.Fatalf("status %d codes %d", resp.StatusCode, len(got.Codes))
	}
	seen := map[string]bool{}
	for _, code := range got.Codes {
		if !validCode(code) || seen[code] {
			t.Fatalf("bad code %q", code)
		}
		seen[code] = true
	}
	page, err := PageRows(context.Background(), th.db, 0)
	if err != nil || len(page.Rows) != 12 {
		t.Fatalf("pull codes: %d %v", len(page.Rows), err)
	}
	for _, row := range page.Rows {
		if row["entity"] != EntityCode || row["box_id"] != nil {
			t.Fatalf("unexpected code row: %+v", row)
		}
	}
}

func TestPageRowsPagingAndTombstones(t *testing.T) {
	th := newHarness(t)
	for i := 0; i < 501; i++ {
		th.apply(t, mutation(EntityBox, newID(), "upsert", stamp(0), map[string]any{"name": "Box"}))
	}
	first, err := PageRows(context.Background(), th.db, 0)
	if err != nil || len(first.Rows) != 500 || !first.More {
		t.Fatalf("first page: %d %v %v", len(first.Rows), first.More, err)
	}
	second, err := PageRows(context.Background(), th.db, first.Cursor)
	if err != nil || len(second.Rows) != 1 || second.More {
		t.Fatalf("second page: %d %v %v", len(second.Rows), second.More, err)
	}
	id := newID()
	th.apply(t, mutation(EntityBox, id, "upsert", stamp(0), map[string]any{"name": "Dead"}))
	th.apply(t, mutation(EntityBox, id, "delete", stamp(time.Second), nil))
	third, _ := PageRows(context.Background(), th.db, second.Cursor)
	found := false
	for _, row := range third.Rows {
		if row["id"] == id && row["deleted_at"] != nil {
			found = true
		}
	}
	if !found {
		t.Fatal("tombstone missing from pull")
	}
}

func TestSnapshotCompleteAndConsistent(t *testing.T) {
	th := newHarness(t)
	first := newID()
	th.apply(t, mutation(EntityBox, first, "upsert", stamp(0), map[string]any{"name": "First"}))
	second := newID()
	th.apply(t, mutation(EntityBox, second, "upsert", stamp(time.Second), map[string]any{"name": "Second"}))
	snapshot, err := SnapshotRows(context.Background(), th.db)
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Rows) < 2 || snapshot.ReadThrough != 3 {
		t.Fatalf("snapshot: rows=%d read_through=%d", len(snapshot.Rows), snapshot.ReadThrough)
	}
	var previous int64
	for i, row := range snapshot.Rows {
		seq, ok := row["server_seq"].(int64)
		if !ok || seq <= previous || seq > snapshot.ReadThrough {
			t.Fatalf("row %d: %+v", i, row)
		}
		previous = seq
	}
	if snapshot.Rows[len(snapshot.Rows)-2]["id"] != first || snapshot.Rows[len(snapshot.Rows)-1]["id"] != second {
		t.Fatalf("box rows: %+v", snapshot.Rows)
	}
	th.apply(t, mutation(EntityBox, second, "upsert", stamp(2*time.Second), map[string]any{"name": "Later"}))
	if snapshot.Rows[len(snapshot.Rows)-1]["name"] != "Second" {
		t.Fatal("snapshot changed with later server state")
	}
}

func TestPhotoUploadAndDownload(t *testing.T) {
	th := newHarness(t)
	router := chi.NewRouter()
	router.Put("/api/photos/{sha256}", th.h.HandlePutPhoto)
	router.Get("/api/photos/{sha256}", th.h.HandleGetPhoto)
	server := httptest.NewServer(router)
	defer server.Close()

	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatal(err)
	}
	body := buf.Bytes()
	sha := sha256Hex(body)
	url := server.URL + "/api/photos/" + sha
	req, _ := http.NewRequest(http.MethodPut, url, bytes.NewReader(body))
	resp, err := server.Client().Do(req)
	if err != nil || resp.StatusCode != http.StatusNoContent {
		t.Fatalf("put: %d %v", resp.StatusCode, err)
	}
	resp.Body.Close()

	resp, err = server.Client().Get(url)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("get: %d %v", resp.StatusCode, err)
	}
	if got := resp.Header.Get("Cache-Control"); got != "private, max-age=31536000, immutable" {
		t.Fatalf("cache: %q", got)
	}
	resp.Body.Close()

	req, _ = http.NewRequest(http.MethodPut, server.URL+"/api/photos/"+strings.Repeat("0", 64), bytes.NewReader(body))
	resp, _ = server.Client().Do(req)
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("mismatch: %d", resp.StatusCode)
	}
	resp.Body.Close()

	req, _ = http.NewRequest(http.MethodPut, url, bytes.NewReader([]byte("not a jpeg")))
	resp, _ = server.Client().Do(req)
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("not jpeg: %d", resp.StatusCode)
	}
	resp.Body.Close()

	large := make([]byte, MaxPhotoBytes+1)
	copy(large, body)
	largeSHA := sha256Hex(large)
	req, _ = http.NewRequest(http.MethodPut, server.URL+"/api/photos/"+largeSHA, bytes.NewReader(large))
	resp, _ = server.Client().Do(req)
	if resp.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("too large: %d", resp.StatusCode)
	}
	resp.Body.Close()
}

func TestForgedActorIgnored(t *testing.T) {
	th := newHarness(t)
	server, cookie, actorID := th.pushServer(t)
	id := newID()
	forged := newID()
	got := th.postPush(t, server, cookie, map[string]any{
		"client_id": newID(),
		"mutations": []any{map[string]any{
			"client_seq": 1, "entity": EntityBox, "entity_id": id, "op": "upsert",
			"payload": map[string]any{"name": "Box"}, "occurred_at": stamp(0), "actor_id": forged,
		}},
	})
	if got.status != http.StatusOK || len(got.push.Applied) != 1 {
		t.Fatalf("push: %d %+v", got.status, got.push)
	}
	if row := th.row(t, EntityBox, id); stringAt(row, "updated_by") != actorID {
		t.Fatalf("row actor: got %q want %q", stringAt(row, "updated_by"), actorID)
	}
	var logged string
	if err := th.db.QueryRow("SELECT actor_id FROM mutations").Scan(&logged); err != nil {
		t.Fatal(err)
	}
	if logged != actorID {
		t.Fatalf("logged actor: got %q want %q (forged %q)", logged, actorID, forged)
	}
}

func TestPushProcessesClientSeqOrder(t *testing.T) {
	th := newHarness(t)
	server, cookie, _ := th.pushServer(t)
	id := newID()
	at := stamp(0)
	got := th.postPush(t, server, cookie, map[string]any{
		"client_id": newID(),
		"mutations": []any{
			mutationSeq(2, EntityBox, id, "upsert", at, map[string]any{"name": "Second"}),
			mutationSeq(1, EntityBox, id, "upsert", at, map[string]any{"name": "First"}),
		},
	})
	if got.status != http.StatusOK || len(got.push.Applied) != 2 ||
		got.push.Applied[0] != 1 || got.push.Applied[1] != 2 {
		t.Fatalf("applied order: %d %+v", got.status, got.push)
	}
	if row := th.row(t, EntityBox, id); stringAt(row, "name") != "Second" {
		t.Fatalf("client_seq tie not broken by order: %q", stringAt(row, "name"))
	}
	var firstSeq, secondSeq int64
	th.db.QueryRow("SELECT applied_seq FROM mutations WHERE client_seq = 1").Scan(&firstSeq)
	th.db.QueryRow("SELECT applied_seq FROM mutations WHERE client_seq = 2").Scan(&secondSeq)
	if firstSeq >= secondSeq {
		t.Fatalf("server_seq order: %d >= %d", firstSeq, secondSeq)
	}
}

func TestRejectedMutationReplayIsConflictAgain(t *testing.T) {
	th := newHarness(t)
	server, cookie, _ := th.pushServer(t)
	clientID := newID()
	body := map[string]any{
		"client_id": clientID,
		"mutations": []any{
			mutationSeq(1, EntityCode, newID(), "upsert", stamp(0), map[string]any{"code": "B!"}),
		},
	}
	first := th.postPush(t, server, cookie, body)
	if first.status != http.StatusOK || len(first.push.Conflicts) != 1 || len(first.push.Applied) != 0 {
		t.Fatalf("first push: %d %+v", first.status, first.push)
	}
	second := th.postPush(t, server, cookie, body)
	if second.status != http.StatusOK || len(second.push.Conflicts) != 1 || len(second.push.Applied) != 0 {
		t.Fatalf("replay: %d %+v", second.status, second.push)
	}
	if second.push.Conflicts[0].Reason != first.push.Conflicts[0].Reason ||
		second.push.Conflicts[0].ClientSeq != first.push.Conflicts[0].ClientSeq ||
		second.push.Conflicts[0].Message == "" || second.push.Conflicts[0].Message != first.push.Conflicts[0].Message {
		t.Fatalf("conflict changed: %+v vs %+v", first.push.Conflicts, second.push.Conflicts)
	}
	var logs int
	th.db.QueryRow("SELECT COUNT(*) FROM mutations").Scan(&logs)
	if logs != 1 {
		t.Fatalf("replay inserted %d log rows", logs)
	}
	// Both lists are acks: the client can drop every seq from its queue.
	acked := append(append([]int64{}, first.push.Applied...), first.push.Conflicts[0].ClientSeq)
	if len(acked) != 1 {
		t.Fatalf("queue not drainable: %v", acked)
	}
}

func TestSmallClockSkewIsNotClamped(t *testing.T) {
	th := newHarness(t)
	id := newID()
	at := time.Now().UTC().Add(2 * time.Minute).Truncate(time.Second)
	out, reason := th.apply(t, mutation(EntitySection, id, "upsert", at.Format(time.RFC3339),
		map[string]any{"name": "Food"}))
	if !out.applied || reason != "" {
		t.Fatalf("skewed write: %+v %q", out, reason)
	}
	stored, err := time.Parse(time.RFC3339, stringAt(th.row(t, EntitySection, id), "updated_at"))
	if err != nil {
		t.Fatal(err)
	}
	if delta := stored.Sub(at); delta < -2*time.Second || delta > 2*time.Second {
		t.Fatalf("2 min skew was clamped: stored %v want %v", stored, at)
	}
}

func TestLocationPlanBlockStaysInsideTheGrid(t *testing.T) {
	th := newHarness(t)
	id := newID()
	for i, block := range [][4]int{{11, 0, 2, 1}, {0, 11, 1, 2}, {-1, 0, 1, 1}, {0, 0, 1, 0}, {0, 0, 13, 1}} {
		out, reason := th.apply(t, mutation(EntityLocation, id, "upsert", stamp(0), map[string]any{
			"name": "Regal", "plan_x": block[0], "plan_y": block[1], "plan_w": block[2], "plan_h": block[3]}))
		if out.applied || reason != "invalid" {
			t.Fatalf("block %d accepted: %+v %q", i, out, reason)
		}
	}
	out, reason := th.apply(t, mutation(EntityLocation, id, "upsert", stamp(0), map[string]any{
		"name": "Regal", "plan_x": 8, "plan_y": 10, "plan_w": 4, "plan_h": 2}))
	if !out.applied || reason != "" {
		t.Fatalf("block at the edge rejected: %+v %q", out, reason)
	}
}

func TestRoomSizeBoundsItsBlocks(t *testing.T) {
	th := newHarness(t)
	room, shelf := newID(), newID()
	set := func(id string, payload map[string]any) (bool, string) {
		out, reason := th.apply(t, mutation(EntityLocation, id, "upsert", stamp(0), payload))
		return out.applied, reason
	}
	if ok, reason := set(room, map[string]any{"name": "Keller", "kind": "room", "grid_w": 25, "grid_h": 4}); ok || reason != "invalid" {
		t.Fatalf("room of 25 cells accepted: %q", reason)
	}
	if ok, reason := set(room, map[string]any{"name": "Keller", "kind": "room", "grid_w": 6, "grid_h": 4}); !ok {
		t.Fatalf("room 6 x 4 rejected: %q", reason)
	}
	block := func(x, y, w, h int) map[string]any {
		return map[string]any{"name": "Regal", "kind": "furniture", "parent_id": room, "plan_x": x, "plan_y": y, "plan_w": w, "plan_h": h}
	}
	if ok, reason := set(shelf, block(5, 0, 2, 1)); ok || reason != "invalid" {
		t.Fatalf("block outside the room accepted: %q", reason)
	}
	if ok, reason := set(shelf, block(4, 2, 2, 2)); !ok {
		t.Fatalf("block inside the room rejected: %q", reason)
	}
	if ok, reason := set(room, map[string]any{"name": "Keller", "kind": "room", "grid_w": 5, "grid_h": 4}); ok || reason != "invalid" {
		t.Fatalf("room shrunk past its shelf: %q", reason)
	}
	if ok, reason := set(room, map[string]any{"name": "Keller", "kind": "room", "grid_w": 24, "grid_h": 24}); !ok {
		t.Fatalf("room 24 x 24 rejected: %q", reason)
	}
	if ok, reason := set(shelf, block(20, 20, 4, 4)); !ok {
		t.Fatalf("block in the grown room rejected: %q", reason)
	}
}

func TestStackHasNoSubLocationsAndBoxesKeepPlacedAt(t *testing.T) {
	th := newHarness(t)
	stack, shelf := newID(), newID()
	if out, reason := th.apply(t, mutation(EntityLocation, stack, "upsert", stamp(0), map[string]any{"name": "Stapel", "kind": "stack"})); !out.applied {
		t.Fatalf("stack rejected: %q", reason)
	}
	if out, reason := th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(0), map[string]any{"name": "Fach", "parent_id": stack})); out.applied || reason != "invalid" {
		t.Fatalf("child of a stack accepted: %+v %q", out, reason)
	}
	th.apply(t, mutation(EntityLocation, shelf, "upsert", stamp(0), map[string]any{"name": "Regal", "kind": "furniture"}))
	th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(0), map[string]any{"name": "Fach", "parent_id": shelf, "kind": "position"}))
	if out, reason := th.apply(t, mutation(EntityLocation, shelf, "upsert", stamp(time.Second), map[string]any{"name": "Regal", "kind": "stack"})); out.applied || reason != "invalid" {
		t.Fatalf("shelf with a compartment became a stack: %+v %q", out, reason)
	}
	if out, reason := th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(0), map[string]any{"name": "Truhe", "kind": "furniture", "icon": "freezer"})); !out.applied {
		t.Fatalf("freezer rejected: %q", reason)
	}
	for _, bad := range []map[string]any{{"name": "A", "kind": "furniture", "icon": "sofa"}, {"name": "B", "kind": "room", "icon": "freezer"}} {
		if out, reason := th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(0), bad)); out.applied || reason != "invalid" {
			t.Fatalf("icon accepted: %+v %q", out, reason)
		}
	}
	box := newID()
	if out, reason := th.apply(t, mutation(EntityBox, box, "upsert", stamp(0), map[string]any{"location_id": stack, "placed_at": "yesterday"})); out.applied || reason != "invalid" {
		t.Fatalf("bad placed_at accepted: %+v %q", out, reason)
	}
	if out, reason := th.apply(t, mutation(EntityBox, box, "upsert", stamp(0), map[string]any{"location_id": stack, "placed_at": "2026-11-30T10:00:00.000Z"})); !out.applied {
		t.Fatalf("box rejected: %q", reason)
	}
	var placed string
	if err := th.db.QueryRow("SELECT placed_at FROM boxes WHERE id = ?", box).Scan(&placed); err != nil || placed != "2026-11-30T10:00:00.000Z" {
		t.Fatalf("placed_at %q %v", placed, err)
	}
}

func TestLocationParentMustBeLive(t *testing.T) {
	th := newHarness(t)
	parent := newID()
	th.apply(t, mutation(EntityLocation, parent, "upsert", stamp(0), map[string]any{"name": "Keller"}))
	th.apply(t, mutation(EntityLocation, parent, "delete", stamp(time.Second), nil))
	out, reason := th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(2*time.Second),
		map[string]any{"name": "Child", "parent_id": parent}))
	if out.applied || reason != "conflict" {
		t.Fatalf("tombstoned parent accepted: %+v %q", out, reason)
	}
	out, reason = th.apply(t, mutation(EntityLocation, newID(), "upsert", stamp(2*time.Second),
		map[string]any{"name": "Ghost", "parent_id": newID()}))
	if out.applied || reason != "conflict" {
		t.Fatalf("dangling parent accepted: %+v %q", out, reason)
	}
}

func TestSectionSlugUniqueAmongLive(t *testing.T) {
	th := newHarness(t)
	first := newID()
	th.apply(t, mutation(EntitySection, first, "upsert", stamp(0), map[string]any{
		"name": "Food", "slug": "shared",
	}))
	out, reason := th.apply(t, mutation(EntitySection, newID(), "upsert", stamp(time.Second), map[string]any{
		"name": "Clothes", "slug": "shared",
	}))
	if out.applied || reason != "conflict" {
		t.Fatalf("duplicate slug accepted: %+v %q", out, reason)
	}
	th.apply(t, mutation(EntitySection, first, "delete", stamp(2*time.Second), nil))
	out, reason = th.apply(t, mutation(EntitySection, newID(), "upsert", stamp(3*time.Second), map[string]any{
		"name": "Clothes", "slug": "shared",
	}))
	if !out.applied || reason != "" {
		t.Fatalf("slug of deleted section not reusable: %+v %q", out, reason)
	}
}

func jpegBody(t *testing.T, width, height int, withEXIF bool) []byte {
	t.Helper()
	var buf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatal(err)
	}
	base := buf.Bytes()
	if !withEXIF {
		return base
	}
	payload := append([]byte("Exif\x00\x00"), []byte("MM\x00*\x00\x00\x00\x08")...)
	segment := []byte{0xff, 0xe1, byte((len(payload) + 2) >> 8), byte(len(payload) + 2)}
	out := append([]byte{}, base[:2]...)
	out = append(out, segment...)
	out = append(out, payload...)
	return append(out, base[2:]...)
}

func TestPhotoValidationRejectsEXIFAndLargeSide(t *testing.T) {
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })
	th := newHarness(t)
	router := chi.NewRouter()
	router.Use(middleware.RequestID)
	router.Put("/api/photos/{sha256}", th.h.HandlePutPhoto)
	server := httptest.NewServer(router)
	defer server.Close()
	put := func(body []byte) (int, string) {
		t.Helper()
		url := server.URL + "/api/photos/" + sha256Hex(body)
		req, _ := http.NewRequest(http.MethodPut, url, bytes.NewReader(body))
		resp, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = resp.Body.Close() }()
		data, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(data)
	}
	for _, tc := range []struct {
		name string
		body []byte
		want string
	}{
		{"exif", jpegBody(t, 2, 2, true), "EXIF"},
		{"oversized", jpegBody(t, 2000, 2, false), "1600"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			logs.Reset()
			status, body := put(tc.body)
			if status != http.StatusBadRequest || !strings.Contains(body, `"error":"invalid"`) ||
				!strings.Contains(body, tc.want) {
				t.Fatalf("upload: %d %s", status, body)
			}
			for _, field := range []string{"photo upload rejected", "request_id=", "sha256=" + sha256Hex(tc.body), "status=400", "code=invalid", "reason="} {
				if !strings.Contains(logs.String(), field) {
					t.Errorf("sanitized rejection log lacks %q: %s", field, logs.String())
				}
			}
		})
	}
	if status, body := put(jpegBody(t, 1600, 2, false)); status != http.StatusNoContent {
		t.Fatalf("valid upload rejected: %d %s", status, body)
	}
	// Stored bytes are exactly the uploaded bytes (content addressed, no re-encode).
	clean := jpegBody(t, 1600, 2, false)
	sha := sha256Hex(clean)
	stored, err := os.ReadFile(filepath.Join(th.photosDir, sha[:2], sha+".jpg"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(stored, clean) {
		t.Fatal("stored bytes differ from uploaded bytes")
	}
}

func TestValidCode(t *testing.T) {
	for _, code := range []string{"0123456789", "IGEL-BIRNE-427", "WINTERJACKEN", "A-1"} {
		if !validCode(code) {
			t.Errorf("%q should be valid", code)
		}
	}
	for _, code := range []string{"AB", "-ABC", "ABC-", "A--B", "abc", "ÄPFEL", "A B", strings.Repeat("A", 33)} {
		if validCode(code) {
			t.Errorf("%q should be invalid", code)
		}
	}
	for _, locale := range []string{"de", "en", "xx"} {
		code, err := randomCode(locale)
		if err != nil || !validCode(code) {
			t.Errorf("randomCode(%q) = %q, %v", locale, code, err)
		}
	}
}

func TestBoxIconRoundTrip(t *testing.T) {
	th := newHarness(t)
	id := newID()
	th.apply(t, mutation(EntityBox, id, "upsert", stamp(0), map[string]any{"name": "Tools", "icon": "wrench"}))
	var icon string
	if err := th.db.QueryRow("SELECT icon FROM boxes WHERE id = ?", id).Scan(&icon); err != nil || icon != "wrench" {
		t.Fatalf("icon %q %v", icon, err)
	}
}

func TestItemTypeFieldsRoundTrip(t *testing.T) {
	th := newHarness(t)
	section, box, item := newID(), newID(), newID()
	th.apply(t, mutation(EntitySection, section, "upsert", stamp(0), map[string]any{"name": "Truhe", "item_type": "freezer"}))
	th.apply(t, mutation(EntityBox, box, "upsert", stamp(0), map[string]any{"name": "Fach 1", "item_type": "supplies"}))
	th.apply(t, mutation(EntityItem, item, "upsert", stamp(0), map[string]any{
		"box_id": box, "name": "Hackfleisch", "frozen_on": "2026-11-30", "kind": "meat",
		"size": "M", "person": "Anna", "season": "winter", "opened": true, "tag": "Weihnachten", "item_type": "freezer"}))
	var sectionType, boxType, frozen, kind, size, person, season, tag string
	var opened bool
	if err := th.db.QueryRow("SELECT item_type FROM sections WHERE id = ?", section).Scan(&sectionType); err != nil || sectionType != "freezer" {
		t.Fatalf("section type %q %v", sectionType, err)
	}
	if err := th.db.QueryRow("SELECT item_type FROM boxes WHERE id = ?", box).Scan(&boxType); err != nil || boxType != "supplies" {
		t.Fatalf("box type %q %v", boxType, err)
	}
	err := th.db.QueryRow("SELECT frozen_on, kind, size, person, season, opened, tag FROM items WHERE id = ?", item).
		Scan(&frozen, &kind, &size, &person, &season, &opened, &tag)
	if err != nil || frozen != "2026-11-30" || kind != "meat" || size != "M" || person != "Anna" || season != "winter" || !opened || tag != "Weihnachten" {
		t.Fatalf("item %q %q %q %q %q %v %q %v", frozen, kind, size, person, season, opened, tag, err)
	}
	row, err := fullRow(context.Background(), th.db, EntityItem, item)
	if err != nil || row["opened"] != true || row["item_type"] != "freezer" {
		t.Fatalf("pulled opened %v %v", row["opened"], err)
	}
}
