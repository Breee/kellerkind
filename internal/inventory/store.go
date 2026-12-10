package inventory

import (
	"context"
	"database/sql"
	"fmt"
	"sort"
	"strings"
)

type querier interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

var entityColumns = map[string][]string{
	EntitySection:  {"name", "slug", "icon", "color", "sort", "archived_at", "item_type"},
	EntityLocation: {"parent_id", "name", "kind", "sort", "plan_x", "plan_y", "plan_w", "plan_h", "icon", "grid_w", "grid_h"},
	EntityCode:     {"code", "box_id", "batch_id", "retired_at", "created_at"},
	EntityBox:      {"name", "section_id", "location_id", "notes", "photo_id", "icon", "item_type", "placed_at", "compartments"},
	EntityItem:     {"box_id", "name", "quantity", "unit", "expiry", "barcode", "product_name", "notes", "photo_id", "sort", "size", "person", "season", "frozen_on", "kind", "opened", "tag", "item_type", "compartment", "icon"},
	EntityPhoto:    {"sha256", "mime", "width", "height", "bytes", "local_only"},
}

var commonColumns = []string{"updated_at", "updated_by", "server_seq", "deleted_at"}

func nextSeq(ctx context.Context, q querier) (int64, error) {
	var seq int64
	err := q.QueryRowContext(ctx, "UPDATE server_seq SET value = value + 1 WHERE id = 1 RETURNING value").Scan(&seq)
	if err != nil {
		return 0, fmt.Errorf("advance server_seq: %w", err)
	}
	return seq, nil
}

func cursor(ctx context.Context, q querier) (int64, error) {
	var value int64
	err := q.QueryRowContext(ctx, "SELECT value FROM server_seq WHERE id = 1").Scan(&value)
	return value, err
}

func scanMap(rows *sql.Rows) (map[string]any, error) {
	columns, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	values := make([]any, len(columns))
	pointers := make([]any, len(columns))
	for i := range values {
		pointers[i] = &values[i]
	}
	if err := rows.Scan(pointers...); err != nil {
		return nil, err
	}
	result := make(map[string]any, len(columns))
	for i, column := range columns {
		if raw, ok := values[i].([]byte); ok {
			values[i] = string(raw)
		}
		result[column] = values[i]
	}
	return result, nil
}

func currentRow(ctx context.Context, q querier, entity, id string) (map[string]any, bool, error) {
	rows, err := q.QueryContext(ctx, "SELECT * FROM "+entities[entity]+" WHERE id = ?", id)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	if !rows.Next() {
		return nil, false, rows.Err()
	}
	row, err := scanMap(rows)
	return row, err == nil, err
}

func stringAt(row map[string]any, column string) string {
	value, _ := row[column].(string)
	return value
}

func nullableAt(row map[string]any, column string) bool {
	return row[column] != nil && row[column] != ""
}

func liveCount(ctx context.Context, q querier, entity string) (int, error) {
	var n int
	err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM "+entities[entity]+" WHERE deleted_at IS NULL").Scan(&n)
	return n, err
}

func upsertRow(ctx context.Context, q querier, entity, id string, fields map[string]any, seq int64) error {
	values := make(map[string]any, len(fields)+len(commonColumns)+1)
	for key, value := range fields {
		values[key] = value
	}
	values["id"] = id
	for _, column := range commonColumns {
		if _, ok := values[column]; !ok {
			values[column] = nil
		}
	}
	values["server_seq"] = seq
	columns := make([]string, 0, len(values))
	for column := range values {
		columns = append(columns, column)
	}
	sort.Strings(columns)
	quoted := make([]string, len(columns))
	placeholders := make([]string, len(columns))
	args := make([]any, len(columns))
	for i, column := range columns {
		quoted[i] = column
		placeholders[i] = "?"
		args[i] = values[column]
	}
	updates := make([]string, 0, len(columns)-1)
	for _, column := range columns {
		if column == "id" {
			continue
		}
		updates = append(updates, column+" = excluded."+column)
	}
	query := "INSERT INTO " + entities[entity] + " (" + strings.Join(quoted, ", ") + ") VALUES (" +
		strings.Join(placeholders, ", ") + ") ON CONFLICT(id) DO UPDATE SET " + strings.Join(updates, ", ")
	_, err := q.ExecContext(ctx, query, args...)
	return err
}

func tombstone(ctx context.Context, q querier, entity, id, when, actor string, seq int64) error {
	_, err := q.ExecContext(ctx,
		"UPDATE "+entities[entity]+" SET deleted_at = ?, updated_at = ?, updated_by = ?, server_seq = ? WHERE id = ?",
		when, when, actor, seq, id)
	return err
}

func revive(ctx context.Context, q querier, entity, id, when, actor string, seq int64) error {
	_, err := q.ExecContext(ctx,
		"UPDATE "+entities[entity]+" SET deleted_at = NULL, updated_at = ?, updated_by = ?, server_seq = ? WHERE id = ?",
		when, actor, seq, id)
	return err
}

func idsWhere(ctx context.Context, q querier, query string, args ...any) ([]string, error) {
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// PageRows reads up to 500 rows of any entity with server_seq above cursor.
func PageRows(ctx context.Context, db *sql.DB, from int64) (Page, error) {
	rows, err := db.QueryContext(ctx, `SELECT entity, id, server_seq, deleted_at FROM (
		SELECT 'section' AS entity, id, server_seq, deleted_at FROM sections
		UNION ALL SELECT 'location', id, server_seq, deleted_at FROM locations
		UNION ALL SELECT 'code', id, server_seq, deleted_at FROM codes
		UNION ALL SELECT 'box', id, server_seq, deleted_at FROM boxes
		UNION ALL SELECT 'item', id, server_seq, deleted_at FROM items
		UNION ALL SELECT 'photo', id, server_seq, deleted_at FROM photos
	) WHERE server_seq > ? ORDER BY server_seq LIMIT 501`, from)
	if err != nil {
		return Page{}, err
	}
	type reference struct {
		entity string
		id     string
		seq    int64
	}
	refs := []reference{}
	for rows.Next() {
		var ref reference
		var deleted sql.NullString
		if err := rows.Scan(&ref.entity, &ref.id, &ref.seq, &deleted); err != nil {
			_ = rows.Close()
			return Page{}, err
		}
		refs = append(refs, ref)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return Page{}, err
	}
	_ = rows.Close()

	page := Page{Rows: []map[string]any{}, Cursor: from}
	for _, ref := range refs {
		row, err := fullRow(ctx, db, ref.entity, ref.id)
		if err != nil {
			return Page{}, err
		}
		page.Rows = append(page.Rows, row)
		page.Cursor = ref.seq
	}
	if len(page.Rows) > PageSize {
		page.Cursor = refs[PageSize-1].seq
		page.Rows = page.Rows[:PageSize]
		page.More = true
	}
	return page, nil
}

func fullRow(ctx context.Context, q querier, entity, id string) (map[string]any, error) {
	row, _, err := currentRow(ctx, q, entity, id)
	if err != nil {
		return nil, err
	}
	for _, flag := range []string{"local_only", "opened"} {
		if n, ok := row[flag].(int64); ok {
			row[flag] = n != 0
		}
	}
	row["entity"] = entity
	return row, nil
}
