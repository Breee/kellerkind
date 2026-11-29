// Package sealed encrypts sensitive values at rest with a dedicated data key.
package sealed

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strings"
)

// MinKeyLength is the minimum length of a data key.
const MinKeyLength = 32

const prefix = "enc:v1:"

// ErrKey is returned when a value cannot be decrypted with the data key.
var ErrKey = errors.New("cannot decrypt: wrong or missing data key")

// Box seals and opens values with AES-256-GCM derived from the data key.
type Box struct{ aead cipher.AEAD }

// New creates a box for key.
func New(key string) (*Box, error) {
	if len(key) < MinKeyLength {
		return nil, errors.New("data key is too short")
	}
	sum := sha256.Sum256([]byte("kellerkind-data:" + key))
	block, err := aes.NewCipher(sum[:])
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &Box{aead: aead}, nil
}

// Seal encrypts a value. Empty values stay empty.
func (b *Box) Seal(value string) (string, error) {
	if value == "" {
		return "", nil
	}
	nonce := make([]byte, b.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := b.aead.Seal(nonce, nonce, []byte(value), nil)
	return prefix + base64.RawStdEncoding.EncodeToString(sealed), nil
}

// Open decrypts a value sealed with Seal.
func (b *Box) Open(value string) (string, error) {
	encoded, ok := strings.CutPrefix(value, prefix)
	if !ok {
		return value, nil
	}
	raw, err := base64.RawStdEncoding.DecodeString(encoded)
	if err != nil || len(raw) < b.aead.NonceSize() {
		return "", ErrKey
	}
	plain, err := b.aead.Open(nil, raw[:b.aead.NonceSize()], raw[b.aead.NonceSize():], nil)
	if err != nil {
		return "", ErrKey
	}
	return string(plain), nil
}
