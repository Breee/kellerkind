package off

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	"github.com/Breee/kellerkind/internal/httpx"
)

// Handler serves the barcode lookup endpoint.
type Handler struct{ client *Client }

// NewHandler creates a lookup handler around client.
func NewHandler(client *Client) *Handler { return &Handler{client: client} }

// HandleLookup proxies one EAN to Open Food Facts. Only safe text is returned;
// the client renders it as text, never as HTML.
func (h *Handler) HandleLookup(w http.ResponseWriter, r *http.Request) {
	barcode := chi.URLParam(r, "code")
	if !validBarcode(barcode) {
		httpx.Invalid(w, "The barcode must be an 8, 12 or 13 digit EAN or UPC.")
		return
	}
	product, err := h.client.LookupLocale(r.Context(), barcode, r.Header.Get("Accept-Language"))
	if errors.Is(err, ErrNotFound) {
		httpx.NotFound(w, "No product is known for this barcode.")
		return
	}
	if err != nil {
		if errors.Is(err, ErrRateLimited) {
			w.Header().Set("Retry-After", "60")
			httpx.WriteError(w, http.StatusServiceUnavailable, "rate_limited",
				"Product lookup is limited to 10 new products per minute. Try again shortly.")
			return
		}
		httpx.WriteError(w, http.StatusServiceUnavailable, httpx.CodeUpstream,
			"The product lookup is temporarily unavailable.")
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"barcode": barcode, "product_name": product.Name,
		"brand": product.Brand, "quantity": product.Quantity,
	})
}
