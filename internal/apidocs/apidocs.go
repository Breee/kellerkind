// Package apidocs serves the OpenAPI description of the HTTP API and an
// offline Swagger UI that reads it. Everything is embedded: no CDN.
package apidocs

import (
	"embed"
	"io/fs"
	"net/http"

	"gopkg.in/yaml.v3"
)

//go:embed openapi.yaml
var spec []byte

//go:embed swagger
var swagger embed.FS

// Spec returns the OpenAPI document.
func Spec() []byte { return spec }

// Paths lists the path templates documented in the OpenAPI document.
func Paths() ([]string, error) {
	var doc struct {
		Paths map[string]map[string]any `yaml:"paths"`
	}
	if err := yaml.Unmarshal(spec, &doc); err != nil {
		return nil, err
	}
	out := make([]string, 0, len(doc.Paths))
	for path := range doc.Paths {
		out = append(out, path)
	}
	return out, nil
}

// Handler serves /api/openapi.yaml and /api/docs (the UI and its assets).
func Handler() (http.Handler, error) {
	assets, err := fs.Sub(swagger, "swagger")
	if err != nil {
		return nil, err
	}
	files := http.FileServer(http.FS(assets))
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/openapi.yaml", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/yaml")
		_, _ = w.Write(spec)
	})
	mux.HandleFunc("GET /api/docs", func(w http.ResponseWriter, _ *http.Request) {
		index, _ := fs.ReadFile(assets, "index.html")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(index)
	})
	mux.Handle("GET /api/docs/", http.StripPrefix("/api/docs/", files))
	return mux, nil
}
