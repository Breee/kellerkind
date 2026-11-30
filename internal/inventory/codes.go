package inventory

import (
	"context"
	"crypto/rand"
	"database/sql"
	"fmt"
	"math/big"
	"net/http"
	"time"

	"github.com/oklog/ulid/v2"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/httpx"
)

// MaxBatch is the number of blank labels that fit on four A4 sheets.
const MaxBatch = 104

// SystemActorID is the fixed ULID used by rows the server creates itself
// (the section seed). It is documented as a system actor in data-model.md.
const SystemActorID = "00000000000000000000000000"

// SeedSections creates the four default sections once per installation. The
// instance flag, not the row count, decides: a household that deletes all
// sections keeps them deleted.
func SeedSections(ctx context.Context, db *sql.DB, locale string) error {
	names := []string{"Food", "Freezer", "Clothes", "Camping"}
	icons := []string{"apple", "snowflake", "shirt", "tent"}
	types := []string{"pantry", "freezer", "clothes", "things"}
	if locale == "de" {
		names = []string{"Essen", "Tiefkühltruhe", "Kleidung", "Camping"}
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var seeded int
	if err := tx.QueryRowContext(ctx, "SELECT sections_seeded FROM instance WHERE id = 1").Scan(&seeded); err != nil {
		return err
	}
	if seeded != 0 {
		return tx.Commit()
	}
	now := time.Now().UTC().Format(time.RFC3339)
	for i, name := range names {
		seq, err := nextSeq(ctx, tx)
		if err != nil {
			return err
		}
		fields := map[string]any{
			"name": name, "slug": slugify(name), "icon": icons[i], "color": "#64748b", "sort": i,
			"item_type": types[i], "archived_at": nil, "updated_at": now, "updated_by": SystemActorID,
			"server_seq": seq, "deleted_at": nil,
		}
		if err := upsertRow(ctx, tx, EntitySection, ulid.Make().String(), fields, seq); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, "UPDATE instance SET sections_seeded = 1 WHERE id = 1"); err != nil {
		return err
	}
	return tx.Commit()
}

// HandleCodesBatch creates unused codes for printing.
func (h *Handler) HandleCodesBatch(w http.ResponseWriter, r *http.Request) {
	identity, _ := auth.IdentityFrom(r.Context())
	var req struct {
		Count  int    `json:"count"`
		Locale string `json:"locale"`
	}
	if !httpx.DecodeJSON(w, r, &req) {
		return
	}
	if req.Count < 1 || req.Count > MaxBatch {
		httpx.Invalid(w, "count must be between 1 and 104.")
		return
	}
	tx, err := h.db.BeginTx(r.Context(), nil)
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	now := time.Now().UTC().Format(time.RFC3339)
	codes := make([]string, 0, req.Count)
	used := map[string]bool{}
	for len(codes) < req.Count {
		code, err := randomCode(req.Locale)
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		if used[code] {
			continue
		}
		var exists int
		if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM codes WHERE code = ?", code).Scan(&exists); err != nil {
			httpx.Internal(w, err)
			return
		}
		if exists > 0 {
			continue
		}
		used[code] = true
		seq, err := nextSeq(r.Context(), tx)
		if err != nil {
			httpx.Internal(w, err)
			return
		}
		fields := map[string]any{
			"code": code, "box_id": nil, "batch_id": nil, "retired_at": nil, "created_at": now,
			"updated_at": now, "updated_by": identity.ID, "server_seq": seq, "deleted_at": nil,
		}
		if err := upsertRow(r.Context(), tx, EntityCode, ulid.Make().String(), fields, seq); err != nil {
			httpx.Internal(w, err)
			return
		}
		codes = append(codes, code)
	}
	if err := tx.Commit(); err != nil {
		httpx.Internal(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"codes": codes})
}

// randomCode makes a memorable code: two words and three digits (ADR 0015).
func randomCode(locale string) (string, error) {
	words, ok := codeWords[locale]
	if !ok {
		words = codeWords["en"]
	}
	pick := func(n int) (int, error) {
		v, err := rand.Int(rand.Reader, big.NewInt(int64(n)))
		if err != nil {
			return 0, fmt.Errorf("random code: %w", err)
		}
		return int(v.Int64()), nil
	}
	a, err := pick(len(words))
	if err != nil {
		return "", err
	}
	b, err := pick(len(words))
	if err != nil {
		return "", err
	}
	n, err := pick(900)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s-%s-%d", words[a], words[b], n+100), nil
}
