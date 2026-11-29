// Command proxy exposes the off package as GET /api/lookup/barcode/{code}.
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"log"
	"net/http"

	"github.com/Breee/kellerkind/pocs/06-off-lookup/off"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:8767", "listen address")
	base := flag.String("base", off.DefaultBaseURL, "Open Food Facts base URL")
	flag.Parse()

	client := &off.Client{
		BaseURL:    *base,
		HTTPClient: &http.Client{},
		Cache:      off.NewMemoryCache(),
	}
	mux := http.NewServeMux()
	mux.Handle("GET /api/lookup/barcode/{code}", lookupHandler(client))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	log.Printf("listening on %s (upstream %s)", *addr, *base)
	log.Fatal(http.ListenAndServe(*addr, mux))
}

// lookupHandler only ever emits JSON. It never writes upstream text into HTML.
func lookupHandler(client *off.Client) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		product, err := client.Lookup(r.Context(), r.PathValue("code"))
		switch {
		case errors.Is(err, off.ErrInvalidBarcode):
			http.Error(w, "invalid barcode", http.StatusBadRequest)
		case errors.Is(err, off.ErrNotFound):
			http.Error(w, "product not found", http.StatusNotFound)
		case err != nil:
			http.Error(w, "upstream error", http.StatusBadGateway)
		default:
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			_ = json.NewEncoder(w).Encode(product)
		}
	})
}
