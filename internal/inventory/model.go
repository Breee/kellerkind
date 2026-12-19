// Package inventory implements the syncable household inventory and its
// photo and code endpoints.
package inventory

import (
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/oklog/ulid/v2"
)

// Entities that flow through the mutation log.
const (
	EntitySection  = "section"
	EntityLocation = "location"
	EntityCode     = "code"
	EntityBox      = "box"
	EntityItem     = "item"
	EntityPhoto    = "photo"
)

var entities = map[string]string{
	EntitySection: "sections", EntityLocation: "locations", EntityCode: "codes",
	EntityBox: "boxes", EntityItem: "items", EntityPhoto: "photos",
}

var liveLimits = map[string]int{
	EntitySection: 50, EntityLocation: 500, EntityCode: 0,
	EntityBox: 10000, EntityItem: 100000, EntityPhoto: 5000,
}

var (
	ErrInvalid  = errors.New("invalid mutation")
	ErrConflict = errors.New("conflict")
)

// Mutation is one client write as stored in the server log.
type Mutation struct {
	ClientID   string          `json:"client_id"`
	ClientSeq  int64           `json:"client_seq"`
	Entity     string          `json:"entity"`
	EntityID   string          `json:"entity_id"`
	Op         string          `json:"op"`
	Payload    json.RawMessage `json:"payload"`
	OccurredAt string          `json:"occurred_at"`
	ActorID    string          `json:"actor_id"`
}

// Conflict describes a mutation that was recorded but did not win.
type Conflict struct {
	ClientSeq       int64  `json:"client_seq"`
	EntityID        string `json:"entity_id"`
	Reason          string `json:"reason"`
	WinnerUpdatedAt string `json:"winner_updated_at"`
	WinnerBy        string `json:"winner_by"`
	Message         string `json:"message"`
}

// PushResponse is the answer to POST /api/sync/push.
type PushResponse struct {
	Applied   []int64    `json:"applied"`
	Cursor    int64      `json:"cursor"`
	Conflicts []Conflict `json:"conflicts"`
}

// Page is the answer to pull.
type Page struct {
	Rows   []map[string]any `json:"rows"`
	Cursor int64            `json:"cursor"`
	More   bool             `json:"more"`
}

// Snapshot is a complete, consistent set of current rows for replica repair.
type Snapshot struct {
	Rows        []map[string]any `json:"rows"`
	ReadThrough int64            `json:"read_through"`
}

func validEntity(entity string) bool {
	_, ok := entities[entity]
	return ok
}

func validULID(id string) bool {
	_, err := ulid.Parse(id)
	return err == nil
}

// validCode accepts 3 to 32 characters A-Z and 0-9 in groups joined by single
// hyphens. Codes are stored in upper case.
func validCode(code string) bool {
	if len(code) < 3 || len(code) > 32 {
		return false
	}
	previous := '-'
	for _, r := range code {
		switch {
		case r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
		case r == '-' && previous != '-':
		default:
			return false
		}
		previous = r
	}
	return previous != '-'
}

func parseTime(value string) (time.Time, error) {
	t, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return time.Time{}, fmt.Errorf("occurred_at must be RFC3339: %w", err)
	}
	return t.UTC(), nil
}

func parseNullableTime(value string) (any, error) {
	if value == "" {
		return nil, nil
	}
	t, err := parseTime(value)
	if err != nil {
		return nil, err
	}
	return t.Format(time.RFC3339), nil
}

func parseDate(value string) (any, error) {
	if value == "" {
		return nil, nil
	}
	t, err := time.Parse("2006-01-02", value)
	if err != nil {
		return nil, errors.New("expiry must be a date")
	}
	return t.Format("2006-01-02"), nil
}

func validBarcode(value string) bool {
	if value == "" {
		return false
	}
	for _, r := range value {
		if r < '0' || r > '9' {
			return false
		}
	}
	return len(value) == 8 || len(value) == 12 || len(value) == 13
}

type fieldMap map[string]json.RawMessage

func (f fieldMap) stringValue(name string) (string, error) {
	raw, ok := f[name]
	if !ok || string(raw) == "null" {
		return "", nil
	}
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return "", fmt.Errorf("%s must be a string", name)
	}
	return value, nil
}

func (f fieldMap) intValue(name string) (int64, error) {
	raw, ok := f[name]
	if !ok || string(raw) == "null" {
		return 0, nil
	}
	var value int64
	if err := json.Unmarshal(raw, &value); err != nil {
		return 0, fmt.Errorf("%s must be an integer", name)
	}
	return value, nil
}

func (f fieldMap) floatValue(name string) (float64, error) {
	raw, ok := f[name]
	if !ok || string(raw) == "null" {
		return 0, nil
	}
	var value float64
	if err := json.Unmarshal(raw, &value); err != nil {
		return 0, fmt.Errorf("%s must be a number", name)
	}
	return value, nil
}

func (f fieldMap) boolValue(name string) (bool, error) {
	raw, ok := f[name]
	if !ok || string(raw) == "null" {
		return false, nil
	}
	var value bool
	if err := json.Unmarshal(raw, &value); err != nil {
		return false, fmt.Errorf("%s must be a boolean", name)
	}
	return value, nil
}

var validItemTypes = map[string]bool{"pantry": true, "freezer": true, "clothes": true, "things": true, "supplies": true}

// PlanSize is the number of columns and rows of a plan grid (F19-03).
const PlanSize = 12

// MaxRoomSize is the largest width or depth of a room in cells (ADR 0019).
const MaxRoomSize = 24
