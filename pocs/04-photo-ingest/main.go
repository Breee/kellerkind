// Command server is the PoC backend for browser-side photo ingest.
// It stores only already-validated JPEGs, keyed by their SHA-256.
package main

import (
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"image/jpeg"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
)

const maxBody = 8 << 20 // 8 MiB, same limit as the browser side

func main() {
	addr := flag.String("addr", "127.0.0.1:8766", "listen address")
	dataDir := flag.String("data", ".data", "directory for {sha256}.jpg files")
	webDir := flag.String("web", "server/web", "directory with the built test page")
	flag.Parse()

	if err := os.MkdirAll(*dataDir, 0o755); err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("PUT /api/photos/{sha256}", putPhoto(*dataDir))
	mux.HandleFunc("GET /api/photos/{sha256}", getPhoto(*dataDir))
	mux.HandleFunc("GET /api/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	mux.Handle("/", http.FileServer(http.Dir(*webDir)))
	log.Printf("listening on %s (data=%s web=%s)", *addr, *dataDir, *webDir)
	log.Fatal(http.ListenAndServe(*addr, mux))
}

func validHash(s string) bool {
	if len(s) != 64 {
		return false
	}
	b, err := hex.DecodeString(s)
	return err == nil && hex.EncodeToString(b) == s // lowercase only
}

func putPhoto(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		want := r.PathValue("sha256")
		if !validHash(want) {
			http.Error(w, "invalid sha256 in path", http.StatusBadRequest)
			return
		}

		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
		if err != nil {
			var tooBig *http.MaxBytesError
			if errors.As(err, &tooBig) {
				http.Error(w, "body exceeds 8 MiB", http.StatusRequestEntityTooLarge)
				return
			}
			http.Error(w, "cannot read body", http.StatusBadRequest)
			return
		}

		sum := sha256.Sum256(body)
		got := hex.EncodeToString(sum[:])
		if subtle.ConstantTimeCompare([]byte(got), []byte(want)) != 1 {
			http.Error(w, "sha256 mismatch: "+got, http.StatusBadRequest)
			return
		}
		if _, err := jpeg.Decode(bytes.NewReader(body)); err != nil {
			http.Error(w, "body is not a decodable JPEG: "+err.Error(), http.StatusUnsupportedMediaType)
			return
		}

		path := filepath.Join(dir, want+".jpg")
		stored, err := os.ReadFile(path)
		if errors.Is(err, os.ErrNotExist) {
			if err := os.WriteFile(path, body, 0o644); err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
		} else if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		} else if !bytes.Equal(stored, body) {
			// Content addressed path with different bytes: never silently overwrite.
			http.Error(w, "existing file differs", http.StatusConflict)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"sha256": got,
			"bytes":  len(body),
			"stored": true,
		})
	}
}

func getPhoto(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		want := r.PathValue("sha256")
		if !validHash(want) {
			http.Error(w, "invalid sha256 in path", http.StatusBadRequest)
			return
		}
		body, err := os.ReadFile(filepath.Join(dir, want+".jpg"))
		if errors.Is(err, os.ErrNotExist) {
			http.NotFound(w, r)
			return
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("Content-Length", fmt.Sprint(len(body)))
		_, _ = w.Write(body)
	}
}
