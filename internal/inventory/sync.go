package inventory

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/httpx"
)

// MaxMutations is the maximum number of writes accepted in one push.
const MaxMutations = 200

// PageSize is the maximum number of rows returned by pull.
const PageSize = 500

var (
	colorPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	hexPattern   = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

var validUnits = map[string]bool{
	"pcs": true, "g": true, "kg": true, "ml": true, "l": true, "pack": true,
}

var validKinds = map[string]bool{
	"site": true, "room": true, "furniture": true, "stack": true, "position": true,
}

var validFurnitureIcons = map[string]bool{"cabinet": true, "freezer": true}

// Handler serves the inventory API.
type Handler struct {
	db        *sql.DB
	photosDir string
}

// NewHandler creates an inventory handler.
func NewHandler(db *sql.DB, photosDir string) *Handler {
	return &Handler{db: db, photosDir: photosDir}
}

type rejection struct {
	reason string
	msg    string
}

func (r rejection) Error() string { return r.msg }

func invalid(msg string) error  { return rejection{reason: "invalid", msg: msg} }
func conflict(msg string) error { return rejection{reason: "conflict", msg: msg} }
func limit(msg string) error    { return rejection{reason: "limit", msg: msg} }

func reasonOf(err error) string {
	var r rejection
	if errors.As(err, &r) {
		return r.reason
	}
	return "invalid"
}

// ErrInvalidPush reports a push the server refuses before applying anything.
var ErrInvalidPush = errors.New("invalid push")

// HandlePush serves POST /api/sync/push.
func (h *Handler) HandlePush(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ClientID  string     `json:"client_id"`
		Mutations []Mutation `json:"mutations"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if !validULID(req.ClientID) || len(req.Mutations) < 1 || len(req.Mutations) > MaxMutations {
		httpx.Invalid(w, "client_id must be a ULID and mutations must contain 1 to 200 entries.")
		return
	}
	identity, ok := auth.IdentityFrom(r.Context())
	if !ok || identity.ID == "" {
		httpx.Unauthorized(w)
		return
	}
	response, err := h.Push(r.Context(), identity.ID, req.ClientID, req.Mutations)
	if errors.Is(err, ErrInvalidPush) {
		httpx.Invalid(w, strings.TrimPrefix(err.Error(), ErrInvalidPush.Error()+": "))
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, response)
}

// Push applies a batch of mutations for actorID in client_seq order. It is the
// single write path for the sync API and the MCP write tools (ADR 0027).
func (h *Handler) Push(ctx context.Context, actorID, clientID string, mutations []Mutation) (PushResponse, error) {
	// LWW ties are broken by server_seq, so client_seq order is part of the
	// protocol, not the order in which the client happened to send the batch.
	sort.SliceStable(mutations, func(i, j int) bool {
		return mutations[i].ClientSeq < mutations[j].ClientSeq
	})

	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return PushResponse{}, err
	}
	defer func() { _ = tx.Rollback() }()

	response := PushResponse{Applied: []int64{}, Conflicts: []Conflict{}}
	for _, mutation := range mutations {
		if mutation.ClientSeq <= 0 {
			return PushResponse{}, fmt.Errorf("%w: Every mutation needs a positive client_seq.", ErrInvalidPush)
		}
		// The actor always comes from the session. A client-sent actor_id is
		// ignored so nobody can attribute an edit to another household member.
		mutation.ActorID = actorID

		var appliedSeq sql.NullInt64
		var reason, winnerAt, winnerBy, message string
		err := tx.QueryRowContext(ctx,
			`SELECT applied_seq, reason, winner_updated_at, winner_by, message
			 FROM mutations WHERE client_id = ? AND client_seq = ?`, clientID, mutation.ClientSeq).
			Scan(&appliedSeq, &reason, &winnerAt, &winnerBy, &message)
		if err != nil && err != sql.ErrNoRows {
			return PushResponse{}, err
		}
		if err == nil {
			// Replay: a rejected mutation is rejected again with the same
			// reason, so it stays in conflicts and the client can drop its seq.
			if appliedSeq.Valid {
				response.Applied = append(response.Applied, mutation.ClientSeq)
			} else {
				response.Conflicts = append(response.Conflicts, Conflict{
					ClientSeq: mutation.ClientSeq, EntityID: mutation.EntityID,
					Reason: reason, WinnerUpdatedAt: winnerAt, WinnerBy: winnerBy, Message: message,
				})
			}
			continue
		}

		outcome, reason, err := h.apply(ctx, tx, mutation)
		if err != nil {
			return PushResponse{}, err
		}
		var applied any
		if outcome.applied {
			applied = outcome.seq
			response.Applied = append(response.Applied, mutation.ClientSeq)
		} else {
			response.Conflicts = append(response.Conflicts, Conflict{
				ClientSeq: mutation.ClientSeq, EntityID: mutation.EntityID,
				Reason: reason, WinnerUpdatedAt: outcome.winnerAt, WinnerBy: outcome.winnerBy,
				Message: outcome.message,
			})
		}
		_, err = tx.ExecContext(ctx,
			`INSERT INTO mutations (client_id, client_seq, entity, entity_id, op, payload, occurred_at,
			 actor_id, applied_seq, reason, winner_updated_at, winner_by, message)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			clientID, mutation.ClientSeq, mutation.Entity, mutation.EntityID, mutation.Op,
			string(mutation.Payload), mutation.OccurredAt, mutation.ActorID, applied,
			reason, outcome.winnerAt, outcome.winnerBy, outcome.message)
		if err != nil {
			return PushResponse{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return PushResponse{}, err
	}
	response.Cursor, err = cursor(ctx, h.db)
	if err != nil {
		return PushResponse{}, err
	}
	return response, nil
}

type outcome struct {
	applied  bool
	seq      int64
	winnerAt string
	winnerBy string
	message  string
}

func rejectionMessage(err error) string {
	var r rejection
	if errors.As(err, &r) {
		return r.msg
	}
	return "The server rejected this change."
}

func (h *Handler) apply(ctx context.Context, tx *sql.Tx, m Mutation) (outcome, string, error) {
	stamp := time.Time{}
	var err error
	if !validEntity(m.Entity) || (m.Op != "upsert" && m.Op != "delete") ||
		!validULID(m.EntityID) || len(m.ActorID) == 0 {
		return outcome{}, "invalid", nil
	}
	stamp, err = parseTime(m.OccurredAt)
	if err != nil {
		return outcome{}, "invalid", nil
	}
	// Small client clock skew is tolerated; larger future timestamps are
	// clamped so a badly set clock cannot win LWW forever.
	if stamp.After(time.Now().UTC().Add(5 * time.Minute)) {
		stamp = time.Now().UTC()
	}
	when := stamp.Format(time.RFC3339)

	row, exists, err := currentRow(ctx, tx, m.Entity, m.EntityID)
	if err != nil {
		return outcome{}, "", err
	}
	if exists && when < stringAt(row, "updated_at") {
		return outcome{winnerAt: stringAt(row, "updated_at"), winnerBy: stringAt(row, "updated_by")}, "lww", nil
	}

	var fields map[string]any
	if m.Op == "upsert" {
		var raw map[string]json.RawMessage
		if err := json.Unmarshal(m.Payload, &raw); err != nil {
			return outcome{}, "invalid", nil
		}
		fields, err = validateUpsert(ctx, tx, m.Entity, m.EntityID, fieldMap(raw), row, exists, when, m.ActorID)
		if err != nil {
			return outcome{winnerAt: stringAt(row, "updated_at"), winnerBy: stringAt(row, "updated_by"), message: rejectionMessage(err)}, reasonOf(err), nil
		}
	} else {
		if err := validateDelete(ctx, tx, m.Entity, m.EntityID, row, exists); err != nil {
			return outcome{winnerAt: stringAt(row, "updated_at"), winnerBy: stringAt(row, "updated_by"), message: rejectionMessage(err)}, reasonOf(err), nil
		}
	}

	seq, err := nextSeq(ctx, tx)
	if err != nil {
		return outcome{}, "", err
	}
	if m.Op == "upsert" {
		fields["updated_at"] = when
		fields["updated_by"] = m.ActorID
		fields["deleted_at"] = nil
		fields["server_seq"] = seq
		if err := upsertRow(ctx, tx, m.Entity, m.EntityID, fields, seq); err != nil {
			return outcome{}, "", err
		}
		if m.Entity == EntityBox && exists && nullableAt(row, "deleted_at") {
			if err := reviveItems(ctx, tx, m.EntityID, stringAt(row, "deleted_at"), when, m.ActorID); err != nil {
				return outcome{}, "", err
			}
		}
	} else {
		if err := deleteRow(ctx, tx, m.Entity, m.EntityID, row, exists, when, m.ActorID, seq); err != nil {
			return outcome{}, "", err
		}
	}
	return outcome{applied: true, seq: seq}, "", nil
}

func reviveItems(ctx context.Context, tx *sql.Tx, boxID, deletedAt, when, actor string) error {
	ids, err := idsWhere(ctx, tx, `SELECT id FROM items WHERE box_id = ? AND deleted_at = ?`, boxID, deletedAt)
	if err != nil {
		return err
	}
	for _, id := range ids {
		seq, err := nextSeq(ctx, tx)
		if err != nil {
			return err
		}
		if err := revive(ctx, tx, EntityItem, id, when, actor, seq); err != nil {
			return err
		}
	}
	return nil
}

func deleteRow(ctx context.Context, tx *sql.Tx, entity, id string, row map[string]any, exists bool, when, actor string, seq int64) error {
	if entity == EntityBox && exists && !nullableAt(row, "deleted_at") {
		ids, err := idsWhere(ctx, tx, `SELECT id FROM items WHERE box_id = ? AND deleted_at IS NULL`, id)
		if err != nil {
			return err
		}
		for _, item := range ids {
			itemSeq, err := nextSeq(ctx, tx)
			if err != nil {
				return err
			}
			if err := tombstone(ctx, tx, EntityItem, item, when, actor, itemSeq); err != nil {
				return err
			}
		}
	}
	return tombstone(ctx, tx, entity, id, when, actor, seq)
}

func validateUpsert(ctx context.Context, tx *sql.Tx, entity, id string, f fieldMap, row map[string]any, exists bool, when, actor string) (map[string]any, error) {
	fields := map[string]any{}
	var fieldErr error
	str := func(name string) string {
		value, err := f.stringValue(name)
		if err != nil && fieldErr == nil {
			fieldErr = err
		}
		return value
	}
	intVal := func(name string) int64 {
		value, err := f.intValue(name)
		if err != nil && fieldErr == nil {
			fieldErr = err
		}
		return value
	}
	floatVal := func(name string) float64 {
		value, err := f.floatValue(name)
		if err != nil && fieldErr == nil {
			fieldErr = err
		}
		return value
	}
	boolVal := func(name string) bool {
		value, err := f.boolValue(name)
		if err != nil && fieldErr == nil {
			fieldErr = err
		}
		return value
	}
	switch entity {
	case EntitySection:
		name := strings.TrimSpace(str("name"))
		if n := len([]rune(name)); n < 1 || n > 40 {
			return nil, invalid("Section name must be 1 to 40 characters.")
		}
		slug := strings.TrimSpace(str("slug"))
		if slug == "" {
			slug = slugify(name)
		}
		icon := str("icon")
		if icon == "" {
			icon = "package"
		}
		if len(icon) > 64 {
			return nil, invalid("Section icon is too long.")
		}
		color := str("color")
		if color == "" {
			color = "#64748b"
		}
		if !colorPattern.MatchString(color) {
			return nil, invalid("Section color must be a six digit hex color.")
		}
		archived, err := parseNullableTime(str("archived_at"))
		if err != nil {
			return nil, invalid("Invalid archived_at.")
		}
		if err := uniqueName(ctx, tx, EntitySection, "name", name, "", id); err != nil {
			return nil, err
		}
		if err := uniqueName(ctx, tx, EntitySection, "slug", slug, "", id); err != nil {
			return nil, err
		}
		itemType := str("item_type")
		if itemType == "" {
			itemType = "things"
		}
		if !validItemTypes[itemType] {
			return nil, invalid("Unknown item type.")
		}
		fields = map[string]any{"name": name, "slug": slug, "icon": icon, "color": color,
			"sort": intVal("sort"), "archived_at": archived, "item_type": itemType}

	case EntityLocation:
		name := strings.TrimSpace(str("name"))
		if n := len([]rune(name)); n < 1 || n > 40 {
			return nil, invalid("Location name must be 1 to 40 characters.")
		}
		parent := strings.TrimSpace(str("parent_id"))
		if parent != "" {
			if !validULID(parent) {
				return nil, invalid("Invalid parent_id.")
			}
			var live int
			if err := tx.QueryRowContext(ctx,
				"SELECT COUNT(*) FROM locations WHERE id = ? AND deleted_at IS NULL", parent).Scan(&live); err != nil {
				return nil, err
			}
			if live == 0 {
				return nil, conflict("Parent location does not exist.")
			}
			var stacks int
			if err := tx.QueryRowContext(ctx,
				"SELECT COUNT(*) FROM locations WHERE id = ? AND kind = 'stack'", parent).Scan(&stacks); err != nil {
				return nil, err
			}
			if stacks > 0 {
				return nil, invalid("A stack has no sub-locations.")
			}
		}
		kind := str("kind")
		if kind == "" {
			kind = "room"
		}
		if !validKinds[kind] {
			return nil, invalid("Unknown location kind.")
		}
		if kind == "stack" {
			var children int
			if err := tx.QueryRowContext(ctx,
				"SELECT COUNT(*) FROM locations WHERE parent_id = ? AND deleted_at IS NULL", id).Scan(&children); err != nil {
				return nil, err
			}
			if children > 0 {
				return nil, invalid("A stack has no sub-locations.")
			}
		}
		if err := checkTree(ctx, tx, id, parent); err != nil {
			return nil, err
		}
		if err := uniqueName(ctx, tx, EntityLocation, "name", name, parent, id); err != nil {
			return nil, err
		}
		x, y, w, h := intVal("plan_x"), intVal("plan_y"), intVal("plan_w"), intVal("plan_h")
		if w == 0 {
			x, y, h = 0, 0, 0
		} else {
			parentW, parentH := int64(PlanSize), int64(PlanSize)
			if parent != "" {
				var gw, gh int64
				if err := tx.QueryRowContext(ctx,
					"SELECT grid_w, grid_h FROM locations WHERE id = ?", parent).Scan(&gw, &gh); err != nil {
					return nil, err
				}
				if gw > 0 && gh > 0 {
					parentW, parentH = gw, gh
				}
			}
			if x < 0 || y < 0 || w < 1 || h < 1 || x+w > parentW || y+h > parentH {
				return nil, invalid("The plan block is outside the grid.")
			}
		}
		gridW, gridH := intVal("grid_w"), intVal("grid_h")
		if kind != "room" || gridW == 0 || gridH == 0 {
			gridW, gridH = 0, 0
		} else {
			if gridW < 1 || gridH < 1 || gridW > MaxRoomSize || gridH > MaxRoomSize {
				return nil, invalid("A room is 1 to 24 cells wide and deep.")
			}
			var outside int
			if err := tx.QueryRowContext(ctx,
				"SELECT COUNT(*) FROM locations WHERE parent_id = ? AND deleted_at IS NULL AND plan_w > 0 AND (plan_x + plan_w > ? OR plan_y + plan_h > ?)",
				id, gridW, gridH).Scan(&outside); err != nil {
				return nil, err
			}
			if outside > 0 {
				return nil, invalid("The room would be smaller than what stands in it.")
			}
		}
		icon := str("icon")
		if icon != "" && (kind != "furniture" || !validFurnitureIcons[icon]) {
			return nil, invalid("Unknown furniture icon.")
		}
		fields = map[string]any{"name": name, "parent_id": nullable(parent), "kind": kind, "sort": intVal("sort"),
			"plan_x": x, "plan_y": y, "plan_w": w, "plan_h": h, "icon": icon, "grid_w": gridW, "grid_h": gridH}

	case EntityCode:
		code := strings.ToUpper(strings.TrimSpace(str("code")))
		if !validCode(code) {
			return nil, invalid("A code must be 3 to 32 letters, digits and single hyphens.")
		}
		boxID := strings.TrimSpace(str("box_id"))
		if boxID != "" && !validULID(boxID) {
			return nil, invalid("Invalid box_id.")
		}
		if exists && stringAt(row, "box_id") != "" && stringAt(row, "box_id") != boxID {
			return nil, conflict("A code cannot be assigned to another box.")
		}
		batch := str("batch_id")
		if len(batch) > 40 {
			return nil, invalid("batch_id is too long.")
		}
		retired, err := parseNullableTime(str("retired_at"))
		if err != nil {
			return nil, invalid("Invalid retired_at.")
		}
		var codeID string
		if err := tx.QueryRowContext(ctx, "SELECT id FROM codes WHERE code = ? AND id != ?", code, id).Scan(&codeID); err == nil {
			return nil, conflict("This code already exists.")
		} else if err != sql.ErrNoRows {
			return nil, err
		}
		created := when
		if exists && stringAt(row, "created_at") != "" {
			created = stringAt(row, "created_at")
		} else if given := str("created_at"); given != "" {
			parsed, err := parseTime(given)
			if err != nil {
				return nil, invalid("Invalid created_at.")
			}
			created = parsed.Format(time.RFC3339)
		}
		fields = map[string]any{"code": code, "box_id": nullable(boxID), "batch_id": nullable(batch),
			"retired_at": retired, "created_at": created}

	case EntityBox:
		name := str("name")
		if len([]rune(name)) > 80 {
			return nil, invalid("Box name must be at most 80 characters.")
		}
		section := strings.TrimSpace(str("section_id"))
		location := strings.TrimSpace(str("location_id"))
		photo := strings.TrimSpace(str("photo_id"))
		for _, value := range []string{section, location, photo} {
			if value != "" && !validULID(value) {
				return nil, invalid("Invalid section_id, location_id or photo_id.")
			}
		}
		notes := str("notes")
		if len([]rune(notes)) > 2000 {
			return nil, invalid("Notes must be at most 2000 characters.")
		}
		icon := str("icon")
		if len(icon) > 64 {
			return nil, invalid("Box icon is too long.")
		}
		itemType := str("item_type")
		if itemType != "" && !validItemTypes[itemType] {
			return nil, invalid("Unknown item type.")
		}
		placedAt := str("placed_at")
		if placedAt != "" {
			if _, err := time.Parse(time.RFC3339, placedAt); err != nil {
				return nil, invalid("placed_at must be a timestamp.")
			}
		}
		compartments, err := normalizeCompartments(str("compartments"))
		if err != nil {
			return nil, invalid(err.Error())
		}
		fields = map[string]any{"name": name, "section_id": nullable(section), "location_id": nullable(location),
			"notes": notes, "photo_id": nullable(photo), "icon": icon, "item_type": itemType, "placed_at": placedAt,
			"compartments": compartments}

	case EntityItem:
		box := strings.TrimSpace(str("box_id"))
		if !validULID(box) {
			return nil, invalid("An item needs a valid box_id.")
		}
		parent, parentExists, err := currentRow(ctx, tx, EntityBox, box)
		if err != nil {
			return nil, err
		}
		name := strings.TrimSpace(str("name"))
		if n := len([]rune(name)); n < 1 || n > 80 {
			return nil, invalid("Item name must be 1 to 80 characters.")
		}
		quantity := floatVal("quantity")
		if quantity < 0 {
			return nil, invalid("Quantity must be a number of zero or more.")
		}
		if quantity == 0 {
			if _, ok := f["quantity"]; !ok {
				quantity = 1
			}
		}
		unit := str("unit")
		if unit == "" {
			unit = "pcs"
		}
		if !validUnits[unit] && len([]rune(unit)) > 16 {
			return nil, invalid("Unit must be a known unit or at most 16 characters.")
		}
		expiry, err := parseDate(str("expiry"))
		if err != nil {
			return nil, invalid(err.Error())
		}
		barcode := str("barcode")
		if barcode != "" && !validBarcode(barcode) {
			return nil, invalid("Barcode must be an EAN-8, UPC-A or EAN-13 digit string.")
		}
		product := str("product_name")
		if len([]rune(product)) > 200 {
			return nil, invalid("product_name is too long.")
		}
		notes := str("notes")
		if len([]rune(notes)) > 2000 {
			return nil, invalid("Notes must be at most 2000 characters.")
		}
		photo := strings.TrimSpace(str("photo_id"))
		if photo != "" && !validULID(photo) {
			return nil, invalid("Invalid photo_id.")
		}
		frozen, err := parseDate(str("frozen_on"))
		if err != nil {
			return nil, invalid(err.Error())
		}
		size, person, season, kind, tag := str("size"), str("person"), str("season"), str("kind"), str("tag")
		for _, value := range []string{size, person, season, kind, tag} {
			if len([]rune(value)) > 40 {
				return nil, invalid("Size, person, season, kind and tag must be at most 40 characters.")
			}
		}
		itemType := str("item_type")
		if itemType != "" && !validItemTypes[itemType] {
			return nil, invalid("Unknown item type.")
		}
		compartment := str("compartment")
		if len([]rune(compartment)) > 40 {
			return nil, invalid("Compartment must be at most 40 characters.")
		}
		// F23-04: the chosen tile icon, a file name from the bundled set. '' = derive it.
		itemIcon := str("icon")
		if len([]rune(itemIcon)) > 64 {
			return nil, invalid("Item icon is too long.")
		}
		if fieldErr != nil {
			return nil, fieldErr
		}
		if !parentExists || nullableAt(parent, "deleted_at") {
			return nil, conflict("The item's box does not exist or has been deleted.")
		}
		fields = map[string]any{"box_id": box, "name": name, "quantity": quantity, "unit": unit, "compartment": compartment,
			"expiry": expiry, "barcode": nullable(barcode), "product_name": nullable(product),
			"notes": notes, "photo_id": nullable(photo), "sort": intVal("sort"),
			"size": size, "person": person, "season": season, "frozen_on": frozen,
			"kind": kind, "opened": boolVal("opened"), "tag": tag, "item_type": itemType, "icon": itemIcon}

	case EntityPhoto:
		sha := strings.ToLower(strings.TrimSpace(str("sha256")))
		if !hexPattern.MatchString(sha) {
			return nil, invalid("sha256 must be 64 hexadecimal characters.")
		}
		mime := str("mime")
		if mime == "" {
			mime = "image/jpeg"
		}
		if mime != "image/jpeg" {
			return nil, invalid("Only image/jpeg is supported in v1.")
		}
		var otherID string
		if err := tx.QueryRowContext(ctx, "SELECT id FROM photos WHERE sha256 = ? AND id != ?", sha, id).Scan(&otherID); err == nil {
			return nil, conflict("This photo already exists.")
		} else if err != sql.ErrNoRows {
			return nil, err
		}
		fields = map[string]any{"sha256": sha, "mime": mime,
			"width": intVal("width"), "height": intVal("height"), "bytes": intVal("bytes"),
			"local_only": boolVal("local_only")}
	}

	if fieldErr != nil {
		return nil, invalid(fieldErr.Error())
	}
	if limitCount, ok := liveLimits[entity]; ok && limitCount > 0 {
		live := row["deleted_at"]
		if !exists || live != nil {
			count, err := liveCount(ctx, tx, entity)
			if err != nil {
				return nil, err
			}
			if count >= limitCount {
				return nil, limit(fmt.Sprintf("The limit of %d %ss is reached.", limitCount, entity))
			}
		}
	}
	return fields, nil
}

func nullable(value string) any {
	if value == "" {
		return nil
	}
	return value
}

func slugify(name string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(name) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
		default:
			b.WriteByte('-')
		}
	}
	return strings.Trim(b.String(), "-")
}

func uniqueName(ctx context.Context, tx *sql.Tx, entity, column, name, parent, id string) error {
	query := "SELECT id FROM " + entities[entity] + " WHERE lower(" + column + ") = lower(?) AND deleted_at IS NULL AND id != ?"
	args := []any{name, id}
	if entity == EntityLocation {
		query += " AND parent_id IS ?"
		args = append(args, nullable(parent))
	}
	var other string
	if err := tx.QueryRowContext(ctx, query, args...).Scan(&other); err == nil {
		return conflict("That name is already in use.")
	} else if err != sql.ErrNoRows {
		return err
	}
	return nil
}

func checkTree(ctx context.Context, tx *sql.Tx, id, parent string) error {
	if parent == "" {
		return nil
	}
	visited := map[string]bool{id: true}
	depth := 0
	for parent != "" {
		if visited[parent] {
			return conflict("A location cannot be its own ancestor.")
		}
		visited[parent] = true
		if depth >= 3 {
			return conflict("Locations are limited to four levels.")
		}
		var next sql.NullString
		if err := tx.QueryRowContext(ctx,
			"SELECT parent_id FROM locations WHERE id = ? AND deleted_at IS NULL", parent).Scan(&next); err != nil {
			if err == sql.ErrNoRows {
				return conflict("Parent location does not exist.")
			}
			return err
		}
		parent = next.String
		depth++
	}
	return nil
}

func validateDelete(ctx context.Context, tx *sql.Tx, entity, id string, row map[string]any, exists bool) error {
	if !exists {
		return nil
	}
	switch entity {
	case EntitySection:
		var n int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM boxes WHERE section_id = ? AND deleted_at IS NULL", id).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return conflict("A section with live boxes cannot be deleted; archive it instead.")
		}
	case EntityLocation:
		var n int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM locations WHERE parent_id = ? AND deleted_at IS NULL", id).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return conflict("A location with children cannot be deleted.")
		}
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM boxes WHERE location_id = ? AND deleted_at IS NULL", id).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return conflict("A location with live boxes cannot be deleted.")
		}
	case EntityPhoto:
		var n int
		if err := tx.QueryRowContext(ctx,
			`SELECT (SELECT COUNT(*) FROM boxes WHERE photo_id = ? AND deleted_at IS NULL)
			      + (SELECT COUNT(*) FROM items WHERE photo_id = ? AND deleted_at IS NULL)`, id, id).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return conflict("A photo referenced by a live box or item cannot be deleted.")
		}
	}
	return nil
}

// HandlePull returns rows with server_seq above the given cursor.
func (h *Handler) HandlePull(w http.ResponseWriter, r *http.Request) {
	page, err := h.page(r)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, page)
}

// HandleSnapshot returns the complete replica to every client. Only the wire
// shape differs for cached clients during the backend-first rollout.
func (h *Handler) HandleSnapshot(w http.ResponseWriter, r *http.Request) {
	snapshot, err := SnapshotRows(r.Context(), h.db)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	if r.URL.Query().Has("cursor") {
		httpx.WriteJSON(w, http.StatusOK, Page{Rows: snapshot.Rows, Cursor: snapshot.ReadThrough, More: false})
		return
	}
	httpx.WriteJSON(w, http.StatusOK, snapshot)
}

func (h *Handler) page(r *http.Request) (Page, error) {
	from := int64(0)
	if raw := r.URL.Query().Get("cursor"); raw != "" {
		parsed, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || parsed < 0 {
			return Page{}, invalid("cursor must be a non-negative integer")
		}
		from = parsed
	}
	return PageRows(r.Context(), h.db, from)
}

// MaxCompartments is the most compartments one box can have.
const MaxCompartments = 12

// normalizeCompartments checks a JSON array of compartment names: 0 to 12
// names, each 1 to 40 characters, no duplicates. The result is canonical JSON.
func normalizeCompartments(raw string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		return "[]", nil
	}
	var names []string
	if err := json.Unmarshal([]byte(raw), &names); err != nil {
		return "", errors.New("Compartments must be a list of names.")
	}
	if len(names) > MaxCompartments {
		return "", errors.New("A box can have at most 12 compartments.")
	}
	seen := map[string]bool{}
	clean := make([]string, 0, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		if n := len([]rune(name)); n < 1 || n > 40 {
			return "", errors.New("Compartment names must be 1 to 40 characters.")
		}
		if seen[name] {
			return "", errors.New("Compartment names must be unique.")
		}
		seen[name] = true
		clean = append(clean, name)
	}
	out, err := json.Marshal(clean)
	if err != nil {
		return "", err
	}
	return string(out), nil
}
