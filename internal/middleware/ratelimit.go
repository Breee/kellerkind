package middleware

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Breee/kellerkind/internal/httpx"
)

// Limiter is a fixed-window request counter keyed by an arbitrary string.
// Counters live in the database when created with NewStoredLimiter.
type Limiter struct {
	limit  int
	window time.Duration
	now    func() time.Time
	db     *sql.DB
	scope  string

	mu      sync.Mutex
	entries map[string]*windowEntry
	sweep   time.Time
}

type windowEntry struct {
	count int
	reset time.Time
}

// NewLimiter allows at most limit requests per key within each window.
func NewLimiter(limit int, window time.Duration) *Limiter {
	return &Limiter{limit: limit, window: window, now: time.Now, entries: make(map[string]*windowEntry)}
}

// NewStoredLimiter keeps counters in the rate_limits table under scope.
func NewStoredLimiter(db *sql.DB, scope string, limit int, window time.Duration) *Limiter {
	l := NewLimiter(limit, window)
	l.db, l.scope = db, scope
	return l
}

func hashKey(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:16])
}

func (l *Limiter) hit(key string, now time.Time) (int, time.Time, error) {
	ts := now.UnixMilli()
	if !now.Before(l.sweep) {
		l.sweep = now.Add(l.window)
		if _, err := l.db.Exec(`DELETE FROM rate_limits WHERE reset_at <= ?`, ts); err != nil {
			return 0, time.Time{}, err
		}
	}
	var count int
	var reset int64
	err := l.db.QueryRow(`
		INSERT INTO rate_limits (scope, key, count, reset_at) VALUES (?, ?, 1, ?)
		ON CONFLICT (scope, key) DO UPDATE SET
			count    = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
			reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END
		RETURNING count, reset_at`,
		l.scope, hashKey(key), now.Add(l.window).UnixMilli(), ts, ts,
	).Scan(&count, &reset)
	return count, time.UnixMilli(reset), err
}

// Allow records a request for key and reports whether it is within the limit.
func (l *Limiter) Allow(key string) (bool, time.Duration) {
	now := l.now()
	if l.db != nil {
		l.mu.Lock()
		count, reset, err := l.hit(key, now)
		l.mu.Unlock()
		if err == nil {
			if count > l.limit {
				return false, reset.Sub(now)
			}
			return true, 0
		}
		// Fail closed: a memory fallback would reset per process (KK-SEC-06).
		slog.Error("rate limit store failed, rejecting", "scope", l.scope, "error", err)
		return false, l.window
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweepLocked(now)
	entry, ok := l.entries[key]
	if !ok || !now.Before(entry.reset) {
		l.entries[key] = &windowEntry{count: 1, reset: now.Add(l.window)}
		return true, 0
	}
	if entry.count >= l.limit {
		return false, entry.reset.Sub(now)
	}
	entry.count++
	return true, 0
}

func (l *Limiter) sweepLocked(now time.Time) {
	if now.Before(l.sweep) {
		return
	}
	l.sweep = now.Add(l.window)
	for key, entry := range l.entries {
		if !now.Before(entry.reset) {
			delete(l.entries, key)
		}
	}
}

// RateLimit rejects requests exceeding the limiter with 429 Too Many Requests.
func RateLimit(limiter *Limiter, trustProxy bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ip := ClientIP(r, trustProxy)
			ok, retryAfter := limiter.Allow(ip)
			if !ok {
				w.Header().Set("Retry-After", strconv.Itoa(int(retryAfter.Seconds())+1))
				slog.Warn("rate limit exceeded", "path", r.URL.Path, "remote", ip)
				httpx.WriteError(w, http.StatusTooManyRequests, httpx.CodeRateLimited, "Too many requests. Please try again later.")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// ClientIP returns the IP address of the client. When trustProxy is set the
// last X-Forwarded-For hop wins; otherwise the connection peer is used.
func ClientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
			parts := strings.Split(forwarded, ",")
			if ip := net.ParseIP(strings.TrimSpace(parts[len(parts)-1])); ip != nil {
				return ip.String()
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
