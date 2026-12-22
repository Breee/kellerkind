// Package mcp serves the Model Context Protocol over HTTP (ADR 0027).
//
// The endpoint speaks JSON-RPC 2.0 (single messages, no batches). Every tool
// is gated by the caller's permissions: a tool the caller may not use is not
// listed and cannot be called. Write tools go through the inventory push path,
// the same write path as the sync API.
package mcp

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/oklog/ulid/v2"

	"github.com/Breee/kellerkind/internal/auth"
	"github.com/Breee/kellerkind/internal/httpx"
	"github.com/Breee/kellerkind/internal/inventory"
)

// ProtocolVersion is the MCP revision this server implements.
const ProtocolVersion = "2025-06-18"

const maxBody = 1 << 20

type request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

const (
	errParse          = -32700
	errInvalidRequest = -32600
	errMethodNotFound = -32601
	errInvalidParams  = -32602
)

// Tool is one MCP tool. Needs is the permission the caller must hold.
type Tool struct {
	Name        string
	Description string
	Needs       string
	Schema      map[string]any
	run         func(ctx context.Context, args map[string]any, who auth.Identity) (any, error)
}

// Server dispatches MCP requests for one instance.
type Server struct {
	db     *sql.DB
	writer *inventory.Handler
	tools  []Tool
}

// New creates the MCP server with the built-in tools.
func New(db *sql.DB, writer *inventory.Handler) *Server {
	s := &Server{db: db, writer: writer}
	s.tools = []Tool{
		s.readTool("list_boxes", "List storage boxes (not deleted).", "box"),
		s.readTool("list_items", "List items (not deleted). Optional arg box_id filters to one box.", "item"),
		s.readTool("list_locations", "List locations (not deleted).", "location"),
		s.readTool("list_expiring", "List items with an expiry date, soonest first.", "item"),
		s.readTool("list_barcodes", "List items that have a barcode.", "item"),
		s.updateItemTool(),
	}
	return s
}

// ServeHTTP handles POST /api/mcp.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		httpx.WriteError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Use POST for MCP.")
		return
	}
	identity, ok := auth.IdentityFrom(r.Context())
	if !ok {
		httpx.Unauthorized(w)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBody))
	if err != nil {
		httpx.Invalid(w, "Request body could not be read.")
		return
	}
	var req request
	if err := json.Unmarshal(body, &req); err != nil {
		httpx.WriteJSON(w, http.StatusOK, response{JSONRPC: "2.0", ID: json.RawMessage("null"),
			Error: &rpcError{Code: errParse, Message: "Parse error."}})
		return
	}
	if req.JSONRPC != "2.0" || req.Method == "" {
		httpx.WriteJSON(w, http.StatusOK, response{JSONRPC: "2.0", ID: json.RawMessage("null"),
			Error: &rpcError{Code: errInvalidRequest, Message: "Invalid JSON-RPC request."}})
		return
	}
	// Notifications carry no id and get no response body.
	if len(req.ID) == 0 {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	result, rerr := s.dispatch(r.Context(), identity, req)
	out := response{JSONRPC: "2.0", ID: req.ID}
	if rerr != nil {
		out.Error = rerr
	} else {
		out.Result = result
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}

func (s *Server) dispatch(ctx context.Context, who auth.Identity, req request) (any, *rpcError) {
	switch req.Method {
	case "initialize":
		return map[string]any{
			"protocolVersion": ProtocolVersion,
			"capabilities":    map[string]any{"tools": map[string]any{}},
			"serverInfo":      map[string]any{"name": "kellerkind", "version": "1"},
		}, nil
	case "ping":
		return map[string]any{}, nil
	case "tools/list":
		list := []map[string]any{}
		for _, t := range s.visible(who) {
			list = append(list, map[string]any{"name": t.Name, "description": t.Description, "inputSchema": t.Schema})
		}
		return map[string]any{"tools": list}, nil
	case "tools/call":
		var p struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &p); err != nil || p.Name == "" {
			return nil, &rpcError{Code: errInvalidParams, Message: "tools/call needs a tool name."}
		}
		tool, ok := s.find(p.Name)
		if !ok || !who.HasPermission(tool.Needs) {
			// Unknown and forbidden tools look the same to the caller.
			return nil, &rpcError{Code: errInvalidParams, Message: "Unknown tool."}
		}
		if p.Arguments == nil {
			p.Arguments = map[string]any{}
		}
		value, err := tool.run(ctx, p.Arguments, who)
		if err != nil {
			return map[string]any{"isError": true,
				"content": []map[string]any{{"type": "text", "text": err.Error()}}}, nil
		}
		text, _ := json.Marshal(value)
		return map[string]any{"content": []map[string]any{{"type": "text", "text": string(text)}}}, nil
	default:
		return nil, &rpcError{Code: errMethodNotFound, Message: fmt.Sprintf("Unknown method %q.", req.Method)}
	}
}

func (s *Server) visible(who auth.Identity) []Tool {
	var out []Tool
	for _, t := range s.tools {
		if who.HasPermission(t.Needs) {
			out = append(out, t)
		}
	}
	return out
}

func (s *Server) find(name string) (Tool, bool) {
	for _, t := range s.tools {
		if t.Name == name {
			return t, true
		}
	}
	return Tool{}, false
}

func (s *Server) readTool(name, description, kind string) Tool {
	return Tool{
		Name: name, Description: description, Needs: auth.PermInventoryRead,
		Schema: map[string]any{"type": "object", "properties": map[string]any{
			"box_id": map[string]any{"type": "string", "description": "Optional box ULID filter (list_items)."},
		}},
		run: func(ctx context.Context, args map[string]any, _ auth.Identity) (any, error) {
			snapshot, err := inventory.SnapshotRows(ctx, s.db)
			if err != nil {
				return nil, err
			}
			return filterRows(snapshot.Rows, name, kind, args), nil
		},
	}
}

// filterRows keeps live rows of the requested kind for the read tools.
func filterRows(rows []map[string]any, name, kind string, args map[string]any) []map[string]any {
	out := []map[string]any{}
	boxFilter, _ := args["box_id"].(string)
	for _, row := range rows {
		if row["entity"] != kind || row["deleted_at"] != nil {
			continue
		}
		if name == "list_items" && boxFilter != "" && row["box_id"] != boxFilter {
			continue
		}
		if name == "list_expiring" {
			if e, _ := row["expiry"].(string); e == "" {
				continue
			}
		}
		if name == "list_barcodes" {
			if b, _ := row["barcode"].(string); b == "" {
				continue
			}
		}
		out = append(out, row)
	}
	return out
}

func (s *Server) updateItemTool() Tool {
	return Tool{
		Name:        "update_item",
		Description: "Change fields of one item. Only the given fields change. Goes through the same write path as the app.",
		Needs:       auth.PermInventoryWrite,
		Schema: map[string]any{"type": "object", "required": []string{"id"}, "properties": map[string]any{
			"id":       map[string]any{"type": "string", "description": "Item ULID."},
			"name":     map[string]any{"type": "string"},
			"quantity": map[string]any{"type": "number"},
			"unit":     map[string]any{"type": "string"},
			"notes":    map[string]any{"type": "string"},
			"expiry":   map[string]any{"type": "string", "description": "YYYY-MM-DD, empty to clear."},
		}},
		run: s.updateItem,
	}
}

func (s *Server) updateItem(ctx context.Context, args map[string]any, who auth.Identity) (any, error) {
	id, _ := args["id"].(string)
	if !validULIDString(id) {
		return nil, fmt.Errorf("id must be an item ULID")
	}
	snapshot, err := inventory.SnapshotRows(ctx, s.db)
	if err != nil {
		return nil, err
	}
	var current map[string]any
	for _, row := range snapshot.Rows {
		if row["entity"] == inventory.EntityItem && row["id"] == id && row["deleted_at"] == nil {
			current = row
			break
		}
	}
	if current == nil {
		return nil, fmt.Errorf("item not found")
	}
	payload := map[string]any{}
	for k, v := range current {
		switch k {
		case "entity", "id", "server_seq", "deleted_at", "updated_at", "updated_by":
			continue
		}
		payload[k] = v
	}
	for _, field := range []string{"name", "unit", "notes", "expiry"} {
		if v, ok := args[field]; ok {
			payload[field] = v
		}
	}
	if v, ok := args["quantity"]; ok {
		payload["quantity"] = v
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	clientID := ulid.Make().String()
	res, err := s.writer.Push(ctx, who.ID, clientID, []inventory.Mutation{{
		ClientID: clientID, ClientSeq: 1, Entity: inventory.EntityItem, EntityID: id,
		Op: "upsert", Payload: raw, OccurredAt: nowRFC3339(),
	}})
	if err != nil {
		return nil, err
	}
	if len(res.Conflicts) > 0 {
		return nil, fmt.Errorf("update rejected: %s", strings.TrimSpace(res.Conflicts[0].Message))
	}
	return map[string]any{"updated": id, "cursor": res.Cursor}, nil
}

func nowRFC3339() string { return time.Now().UTC().Format(time.RFC3339) }

func validULIDString(id string) bool {
	_, err := ulid.Parse(id)
	return err == nil
}
