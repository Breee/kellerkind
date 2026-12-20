package off

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"time"
)

// errCached is reconstructed for a persisted transport/server error. The
// caller only needs to know it is not a not-found result.
var errCached = errors.New("off: cached upstream error")

// SQLCache persists lookup results so a restart keeps the negative cache and
// the retry throttle. Cache rows are disposable; a failed read is a miss.
type SQLCache struct{ db *sql.DB }

// NewSQLCache creates a SQLite-backed cache.
func NewSQLCache(db *sql.DB) *SQLCache { return &SQLCache{db: db} }

const cacheColumns = `status, product_name, product_name_de, product_name_en, brand, quantity, expires_at, next_try_at`

func parseCacheTime(value sql.NullString) time.Time {
	if !value.Valid {
		return time.Time{}
	}
	stamp, err := time.Parse(time.RFC3339, value.String)
	if err != nil {
		return time.Time{}
	}
	return stamp
}

// Get implements Cache.
func (c *SQLCache) Get(barcode string) (Entry, bool) {
	var status, name, nameDE, nameEN, brand, quantity string
	var expires, nextTry sql.NullString
	err := c.db.QueryRowContext(context.Background(),
		"SELECT "+cacheColumns+" FROM barcode_cache WHERE code = ?", barcode).
		Scan(&status, &name, &nameDE, &nameEN, &brand, &quantity, &expires, &nextTry)
	if errors.Is(err, sql.ErrNoRows) {
		return Entry{}, false
	}
	if err != nil {
		slog.Warn("read barcode cache", "error", err)
		return Entry{}, false
	}
	entry := Entry{
		Product: Product{Name: name, NameDE: nameDE, NameEN: nameEN, Brand: brand, Quantity: quantity},
		Expires: parseCacheTime(expires), NextTry: parseCacheTime(nextTry),
	}
	switch status {
	case "found":
	case "not_found":
		entry.Err = ErrNotFound
	case "rate_limited":
		entry.Err = ErrRateLimited
	case "error":
		entry.Err = errCached
	default:
		return Entry{}, false
	}
	return entry, true
}

// Put implements Cache.
func (c *SQLCache) Put(barcode string, entry Entry) {
	status := "found"
	var expires, nextTry any
	switch {
	case errors.Is(entry.Err, ErrNotFound):
		status = "not_found"
		expires = entry.Expires.UTC().Format(time.RFC3339)
	case errors.Is(entry.Err, ErrRateLimited):
		status = "rate_limited"
		nextTry = entry.NextTry.UTC().Format(time.RFC3339)
	case entry.Err != nil:
		status = "error"
		nextTry = entry.NextTry.UTC().Format(time.RFC3339)
	default:
		expires = entry.Expires.UTC().Format(time.RFC3339)
	}
	_, err := c.db.ExecContext(context.Background(), `
		INSERT INTO barcode_cache (code, status, product_name, product_name_de, product_name_en, brand, quantity, expires_at, next_try_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (code) DO UPDATE SET
			status = excluded.status, product_name = excluded.product_name,
			product_name_de = excluded.product_name_de, product_name_en = excluded.product_name_en,
			brand = excluded.brand, quantity = excluded.quantity,
			expires_at = excluded.expires_at, next_try_at = excluded.next_try_at`,
		barcode, status, entry.Product.Name, entry.Product.NameDE, entry.Product.NameEN,
		entry.Product.Brand, entry.Product.Quantity, expires, nextTry)
	if err != nil {
		slog.Warn("write barcode cache", "error", err)
	}
}
