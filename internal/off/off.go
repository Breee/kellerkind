// Package off is a small Open Food Facts v3 lookup client.
package off

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode"
)

const (
	// DefaultBaseURL is the production Open Food Facts deployment.
	DefaultBaseURL = "https://world.openfoodfacts.org"
	// UserAgent identifies the app, as requested by the OFF API docs.
	UserAgent = "Kellerkind/0.1 (https://github.com/Breee/kellerkind)"
	// RequestTimeout is the hard deadline for one upstream request.
	RequestTimeout = 3 * time.Second

	// SuccessTTL is how long a successful lookup is cached.
	SuccessTTL = 30 * 24 * time.Hour
	// NotFoundTTL is how long a "no such product" result is cached (negative caching).
	NotFoundTTL = 24 * time.Hour
	// ErrorRetryAfter is the minimum interval between attempts for a failing barcode.
	ErrorRetryAfter = time.Minute

	// MaxTextLength caps each returned field, in Unicode code points.
	MaxTextLength = 200

	// fields is the exact OFF field selection used by this client.
	fields = "product_name,product_name_de,product_name_en,brands,quantity"
)

var (
	// ErrNotFound means OFF has no product for the barcode (HTTP 404, status "failure",
	// or result.id "product_not_found" in the v3 response).
	ErrNotFound = errors.New("off: product not found")
	// ErrInvalidBarcode means the code is not an 8, 12 or 13 digit EAN/UPC.
	ErrInvalidBarcode = errors.New("off: invalid barcode")
	// ErrRateLimited means the instance's outbound quota is exhausted.
	ErrRateLimited = errors.New("off: outbound rate limit exceeded")
)

// Product is the safe, plain-text subset of an OFF product used by Kellerkind.
type Product struct {
	Name     string `json:"name"`
	NameDE   string `json:"-"`
	NameEN   string `json:"-"`
	Brand    string `json:"brand"`
	Quantity string `json:"quantity"`
}

// Entry is one cached result. Err is non-nil for negative/error entries.
// Expires governs successful and negative entries; NextTry rate-limits retries
// after a transport/server error ("one try per barcode per minute").
type Entry struct {
	Product Product
	Err     error
	Expires time.Time
	NextTry time.Time
}

// Cache stores lookups by barcode. Implementations must be safe for concurrent use.
type Cache interface {
	Get(barcode string) (Entry, bool)
	Put(barcode string, entry Entry)
}

// MemoryCache is a process-local Cache with no eviction other than entry expiry.
type MemoryCache struct {
	mu      sync.Mutex
	entries map[string]Entry
}

// NewMemoryCache returns an empty in-memory cache.
func NewMemoryCache() *MemoryCache {
	return &MemoryCache{entries: make(map[string]Entry)}
}

// Get implements Cache.
func (c *MemoryCache) Get(barcode string) (Entry, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[barcode]
	return e, ok
}

// Put implements Cache.
func (c *MemoryCache) Put(barcode string, entry Entry) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.entries == nil {
		c.entries = make(map[string]Entry)
	}
	c.entries[barcode] = entry
}

// Client performs lookups. All fields are optional; zero values use defaults.
// Quota limits outbound requests; Allow reports whether key may make a call.
// middleware.Limiter satisfies it without off depending on HTTP middleware.
type Quota interface {
	Allow(key string) (bool, time.Duration)
}

type Client struct {
	BaseURL    string
	HTTPClient *http.Client
	Cache      Cache
	Quota      Quota
}

// New returns a Client with production defaults.
func New() *Client {
	return &Client{
		BaseURL:    DefaultBaseURL,
		HTTPClient: &http.Client{},
		Cache:      NewMemoryCache(),
	}
}

var defaultClient = New()

// Lookup is the package-level convenience wrapper, backed by a shared cache.
func Lookup(ctx context.Context, barcode string) (Product, error) {
	return defaultClient.Lookup(ctx, barcode)
}

// Lookup returns the product for barcode, consulting the cache first.
func (c *Client) Lookup(ctx context.Context, barcode string) (Product, error) {
	return c.lookupLocale(ctx, barcode, "de")
}

// LookupLocale prefers an OFF name translated into the household language.
// Both translations are cached; an old entry falls back to its generic name.
func (c *Client) LookupLocale(ctx context.Context, barcode, locale string) (Product, error) {
	locale = strings.ToLower(locale)
	if !strings.HasPrefix(locale, "en") {
		locale = "de"
	} else {
		locale = "en"
	}
	return c.lookupLocale(ctx, barcode, locale)
}

func (c *Client) lookupLocale(ctx context.Context, barcode, locale string) (Product, error) {
	if !validBarcode(barcode) {
		return Product{}, fmt.Errorf("%w: %q", ErrInvalidBarcode, barcode)
	}

	cache := c.Cache
	if cache == nil {
		cache = NewMemoryCache()
	}
	now := time.Now()
	if e, ok := cache.Get(barcode); ok {
		if e.NextTry.After(now) {
			return Product{}, e.Err
		}
		if e.Expires.After(now) {
			if e.Err != nil {
				return Product{}, e.Err
			}
			return localizedProduct(e.Product, locale), nil
		}
	}

	if c.Quota != nil {
		if ok, _ := c.Quota.Allow("openfoodfacts"); !ok {
			return cacheError(cache, barcode, ErrRateLimited)
		}
	}
	base := c.BaseURL
	if base == "" {
		base = DefaultBaseURL
	}
	requestCtx, cancel := context.WithTimeout(ctx, RequestTimeout)
	defer cancel()
	u := strings.TrimRight(base, "/") + "/api/v3/product/" + barcode + ".json?fields=" + fields
	req, err := http.NewRequestWithContext(requestCtx, http.MethodGet, u, nil) // #nosec G704 -- host is the configured lookup service, barcode is digits only
	if err != nil {
		return Product{}, err
	}
	req.Header.Set("User-Agent", UserAgent)

	httpClient := c.HTTPClient
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	resp, err := httpClient.Do(req) // #nosec G704 -- see above
	if err != nil {
		return cacheError(cache, barcode, err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return cacheError(cache, barcode, err)
	}
	if resp.StatusCode == http.StatusNotFound {
		return cacheNotFound(cache, barcode)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return cacheError(cache, barcode, fmt.Errorf("off: upstream status %d", resp.StatusCode))
	}

	var payload struct {
		Status string `json:"status"`
		Result struct {
			ID string `json:"id"`
		} `json:"result"`
		Product struct {
			Name     string `json:"product_name"`
			NameDE   string `json:"product_name_de"`
			NameEN   string `json:"product_name_en"`
			Brand    string `json:"brands"`
			Quantity string `json:"quantity"`
		} `json:"product"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return cacheError(cache, barcode, fmt.Errorf("off: invalid response: %w", err))
	}
	if payload.Status == "failure" || payload.Result.ID == "product_not_found" {
		return cacheNotFound(cache, barcode)
	}
	switch payload.Status {
	case "success", "success_with_warnings", "success_with_errors":
	default:
		return cacheError(cache, barcode, fmt.Errorf("off: unexpected status %q", payload.Status))
	}

	p := Product{
		Name:     clean(payload.Product.Name),
		NameDE:   clean(payload.Product.NameDE),
		NameEN:   clean(payload.Product.NameEN),
		Brand:    clean(payload.Product.Brand),
		Quantity: clean(payload.Product.Quantity),
	}
	cache.Put(barcode, Entry{Product: p, Expires: time.Now().Add(SuccessTTL)})
	return localizedProduct(p, locale), nil
}

func localizedProduct(product Product, locale string) Product {
	localized := product.NameDE
	if locale == "en" {
		localized = product.NameEN
	}
	if localized != "" {
		product.Name = localized
	}
	return product
}

func cacheError(cache Cache, barcode string, err error) (Product, error) {
	cache.Put(barcode, Entry{Err: err, NextTry: time.Now().Add(ErrorRetryAfter)})
	return Product{}, err
}

func cacheNotFound(cache Cache, barcode string) (Product, error) {
	cache.Put(barcode, Entry{Err: ErrNotFound, Expires: time.Now().Add(NotFoundTTL)})
	return Product{}, ErrNotFound
}

func validBarcode(code string) bool {
	if len(code) != 8 && len(code) != 12 && len(code) != 13 {
		return false
	}
	for _, r := range code {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// clean removes all Unicode control characters and caps the field at
// MaxTextLength runes. It deliberately keeps markup characters: the proxy
// returns a JSON string, and escaping for the target context is the
// renderer's job (e.g. textContent, never innerHTML).
func clean(s string) string {
	var b strings.Builder
	n := 0
	for _, r := range s {
		if unicode.IsControl(r) {
			continue
		}
		if n >= MaxTextLength {
			break
		}
		b.WriteRune(r)
		n++
	}
	return strings.TrimSpace(b.String())
}
