// PoC 01 stub: in-memory sync server + static host for web/dist.
// Go stdlib net/http only. Run from this directory: go run .
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
)

const listen = "127.0.0.1:8770"

type Mutation struct {
	ClientSeq  int64          `json:"client_seq"`
	Entity     string         `json:"entity"`
	EntityID   string         `json:"entity_id"`
	Op         string         `json:"op"`
	Payload    map[string]any `json:"payload"`
	OccurredAt string         `json:"occurred_at"`
}

type PushRequest struct {
	ClientID  string     `json:"client_id"`
	Mutations []Mutation `json:"mutations"`
}

type Conflict struct {
	EntityID        string `json:"entity_id"`
	WinnerUpdatedAt string `json:"winner_updated_at"`
	WinnerBy        string `json:"winner_by"`
}

type PushResponse struct {
	Applied   []int64    `json:"applied"`
	Cursor    int64      `json:"cursor"`
	Conflicts []Conflict `json:"conflicts"`
}

type Row struct {
	Entity    string         `json:"entity"`
	EntityID  string         `json:"entity_id"`
	Data      map[string]any `json:"data"`
	ServerSeq int64          `json:"server_seq"`
	UpdatedAt string         `json:"updated_at"`
	Deleted   bool           `json:"deleted"`
	By        string         `json:"by"`
}

type PullResponse struct {
	Rows   []Row `json:"rows"`
	Cursor int64 `json:"cursor"`
}

type state struct {
	mu        sync.Mutex
	serverSeq int64
	rows      map[string]Row // entity/entity_id -> current row (incl. tombstones)
	history   []Row          // every applied row in server_seq order
	seen      map[string]int64
	swSuffix  string
}

func newState() *state {
	return &state{rows: map[string]Row{}, seen: map[string]int64{}}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *state) push(w http.ResponseWriter, r *http.Request) {
	var in PushRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20)).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if in.ClientID == "" || len(in.Mutations) == 0 || len(in.Mutations) > 200 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "client_id required, 1-200 mutations"})
		return
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	resp := PushResponse{Applied: []int64{}, Conflicts: []Conflict{}}
	for _, m := range in.Mutations {
		key := in.ClientID + ":" + strconv.FormatInt(m.ClientSeq, 10)
		if _, dup := s.seen[key]; dup {
			// Idempotent: acknowledge but do not apply a second time.
			resp.Applied = append(resp.Applied, m.ClientSeq)
			continue
		}
		rowKey := m.Entity + "/" + m.EntityID
		cur, exists := s.rows[rowKey]
		win := !exists || m.OccurredAt > cur.UpdatedAt || m.OccurredAt == cur.UpdatedAt
		if win {
			s.serverSeq++
			row := Row{
				Entity: m.Entity, EntityID: m.EntityID, Data: m.Payload,
				ServerSeq: s.serverSeq, UpdatedAt: m.OccurredAt,
				Deleted: m.Op == "delete", By: in.ClientID,
			}
			if row.Data == nil {
				row.Data = map[string]any{}
			}
			s.rows[rowKey] = row
			s.history = append(s.history, row)
			s.seen[key] = s.serverSeq
		} else {
			// Recorded for idempotency, but LWW loses.
			s.seen[key] = cur.ServerSeq
			resp.Conflicts = append(resp.Conflicts, Conflict{
				EntityID: m.EntityID, WinnerUpdatedAt: cur.UpdatedAt, WinnerBy: cur.By,
			})
		}
		resp.Applied = append(resp.Applied, m.ClientSeq)
	}
	resp.Cursor = s.serverSeq
	writeJSON(w, http.StatusOK, resp)
}

func (s *state) pull(w http.ResponseWriter, r *http.Request) {
	cursor, err := strconv.ParseInt(r.URL.Query().Get("cursor"), 10, 64)
	if err != nil || cursor < 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "cursor must be >= 0"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	out := PullResponse{Rows: []Row{}, Cursor: cursor}
	for _, row := range s.history {
		if row.ServerSeq <= cursor {
			continue
		}
		if len(out.Rows) == 500 {
			break
		}
		out.Rows = append(out.Rows, row)
		out.Cursor = row.ServerSeq
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *state) debugState(w http.ResponseWriter, _ *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	rows := make([]Row, 0, len(s.history))
	rows = append(rows, s.history...)
	sort.Slice(rows, func(i, j int) bool { return rows[i].ServerSeq < rows[j].ServerSeq })
	current := make([]Row, 0, len(s.rows))
	for _, row := range s.rows {
		current = append(current, row)
	}
	sort.Slice(current, func(i, j int) bool { return current[i].ServerSeq < current[j].ServerSeq })
	writeJSON(w, http.StatusOK, map[string]any{
		"server_seq": s.serverSeq, "rows": rows, "current": current,
		"seen_count": len(s.seen), "row_count": len(s.rows), "sw_suffix": s.swSuffix,
	})
}

// Test fixture: publish a byte-changed sw.js so the browser sees a new SW version.
// Playwright cannot route *update* requests for the SW main script (issue #14711),
// so the stub changes the served file instead. No app behaviour depends on this.
func (s *state) setSWVersion(w http.ResponseWriter, r *http.Request) {
	var in struct{ Suffix string `json:"suffix"` }
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	s.mu.Lock()
	s.swSuffix = in.Suffix
	s.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "suffix": in.Suffix})
}

func serveStatic(s *state, w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	root := "web/dist"
	if strings.HasPrefix(r.URL.Path, "/api/") {
		http.NotFound(w, r)
		return
	}
	if r.URL.Path == "/sw.js" {
		b, err := os.ReadFile(filepath.Join(root, "sw.js"))
		if err != nil {
			http.Error(w, "sw.js not built", http.StatusInternalServerError)
			return
		}
		s.mu.Lock()
		suffix := s.swSuffix
		s.mu.Unlock()
		if suffix != "" {
			b = append(b, []byte("\n// build: "+suffix+"\n")...)
		}
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		w.Header().Set("Service-Worker-Allowed", "/")
		w.Header().Set("Content-Length", strconv.Itoa(len(b)))
		_, _ = w.Write(b)
		return
	}
	clean := path.Clean("/" + r.URL.Path)
	file := filepath.Join(root, filepath.FromSlash(clean))
	cleanFile := filepath.Clean(file)
	if cleanFile != filepath.Clean(root) && !strings.HasPrefix(cleanFile, filepath.Clean(root)+string(os.PathSeparator)) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	if fi, err := os.Stat(file); err == nil && !fi.IsDir() {
		if strings.HasSuffix(file, ".html") {
			w.Header().Set("Cache-Control", "no-cache")
		}
		http.ServeFile(w, r, file)
		return
	}
	// SPA fallback.
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, filepath.Join(root, "index.html"))
}

func main() {
	s := newState()
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/sync/push", s.push)
	mux.HandleFunc("GET /api/sync/pull", s.pull)
	mux.HandleFunc("GET /api/debug/state", s.debugState)
	mux.HandleFunc("POST /api/debug/sw-version", s.setSWVersion)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { serveStatic(s, w, r) })
	log.Printf("stub listening on http://%s (state: in-memory, handler: net/http)", listen)
	if err := http.ListenAndServe(listen, mux); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
