// Package tokens protects bearer tokens at rest: they are looked up by hash.
package tokens

import (
	"crypto/sha256"
	"encoding/hex"
)

// Hash returns the lookup hash of a token. Tokens are random and long, so a
// plain SHA-256 is enough and keeps lookups working when secrets change.
func Hash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
