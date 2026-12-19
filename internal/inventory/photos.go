package inventory

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image/jpeg"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/Breee/kellerkind/internal/httpx"
	appmiddleware "github.com/Breee/kellerkind/internal/middleware"
)

// MaxPhotoBytes is the largest accepted JPEG upload.
const MaxPhotoBytes = 8 << 20

// MaxPhotoSide is the longest side the server accepts. The client is
// responsible for downscaling (PoC 04); the server only validates.
const MaxPhotoSide = 1600

// Keep rejection diagnostics useful without logging bytes, cookies or headers.
func rejectPhoto(w http.ResponseWriter, r *http.Request, sha string, status int, message string) {
	slog.Warn("photo upload rejected", "request_id", appmiddleware.RequestIDFrom(r.Context()),
		"sha256", sha, "status", status, "code", httpx.CodeInvalid, "reason", message)
	httpx.WriteError(w, status, httpx.CodeInvalid, message)
}

// HandlePutPhoto stores a JPEG under its content hash.
func (h *Handler) HandlePutPhoto(w http.ResponseWriter, r *http.Request) {
	sha := strings.ToLower(chi.URLParam(r, "sha256"))
	if len(sha) != 64 {
		rejectPhoto(w, r, sha, http.StatusBadRequest, "The path must be a sha256 hex digest.")
		return
	}
	if _, err := hex.DecodeString(sha); err != nil {
		rejectPhoto(w, r, sha, http.StatusBadRequest, "The path must be a sha256 hex digest.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, MaxPhotoBytes+1)
	body, err := io.ReadAll(r.Body)
	if err != nil {
		rejectPhoto(w, r, sha, http.StatusRequestEntityTooLarge, "Photos may be at most 8 MB.")
		return
	}
	if len(body) > MaxPhotoBytes {
		rejectPhoto(w, r, sha, http.StatusRequestEntityTooLarge, "Photos may be at most 8 MB.")
		return
	}
	if sum := sha256Hex(body); sum != sha {
		rejectPhoto(w, r, sha, http.StatusBadRequest, "The body does not match the sha256 in the path.")
		return
	}
	if err := validateJPEG(body); err != nil {
		rejectPhoto(w, r, sha, http.StatusBadRequest, err.Error())
		return
	}
	dir := filepath.Join(h.photosDir, sha[:2])
	if err := os.MkdirAll(dir, 0o750); err != nil {
		httpx.Internal(w, err)
		return
	}
	destination := filepath.Join(dir, sha+".jpg")
	if _, err := os.Stat(destination); err == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	temp, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	defer func() { _ = os.Remove(temp.Name()) }()
	if err := temp.Chmod(0o600); err != nil {
		_ = temp.Close()
		httpx.Internal(w, err)
		return
	}
	if _, err := temp.Write(body); err != nil {
		_ = temp.Close()
		httpx.Internal(w, err)
		return
	}
	if err := temp.Close(); err != nil {
		httpx.Internal(w, err)
		return
	}
	if err := os.Rename(temp.Name(), destination); err != nil {
		httpx.Internal(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// validateJPEG enforces the ingest contract: a decodable JPEG, no EXIF APP1
// segment and longest side within MaxPhotoSide. The bytes themselves are
// stored unchanged — the server never re-encodes or strips metadata itself.
func validateJPEG(body []byte) error {
	config, err := jpeg.DecodeConfig(bytes.NewReader(body))
	if err != nil {
		return errors.New("Only JPEG images are accepted.")
	}
	if config.Width > MaxPhotoSide || config.Height > MaxPhotoSide {
		return fmt.Errorf("Photos must be at most %d pixels on the longest side.", MaxPhotoSide)
	}
	if hasEXIF(body) {
		return errors.New("Photos must have EXIF stripped before upload.")
	}
	if _, err := jpeg.Decode(bytes.NewReader(body)); err != nil {
		return errors.New("Only JPEG images are accepted.")
	}
	return nil
}

// hasEXIF reports whether the JPEG contains an APP1 segment before the start
// of scan. APP1 is where camera EXIF (and XMP) metadata lives.
func hasEXIF(data []byte) bool {
	if len(data) < 4 || data[0] != 0xff || data[1] != 0xd8 {
		return false
	}
	for i := 2; i+1 < len(data); {
		if data[i] != 0xff {
			return false
		}
		marker := data[i+1]
		i += 2
		for marker == 0xff && i < len(data) {
			marker = data[i]
			i++
		}
		if marker == 0xda || marker == 0xd9 {
			return false
		}
		if marker == 0xe1 {
			return true
		}
		// Standalone markers carry no length.
		if marker == 0x01 || (marker >= 0xd0 && marker <= 0xd7) {
			continue
		}
		if i+2 > len(data) {
			return false
		}
		length := int(data[i])<<8 | int(data[i+1])
		if length < 2 || i+length > len(data) {
			return false
		}
		i += length
	}
	return false
}

// HandleGetPhoto serves a stored JPEG to a signed-in user.
func (h *Handler) HandleGetPhoto(w http.ResponseWriter, r *http.Request) {
	sha := strings.ToLower(chi.URLParam(r, "sha256"))
	if len(sha) != 64 {
		httpx.NotFound(w, "Photo not found.")
		return
	}
	if _, err := hex.DecodeString(sha); err != nil {
		httpx.NotFound(w, "Photo not found.")
		return
	}
	path := filepath.Join(h.photosDir, sha[:2], sha+".jpg")
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		httpx.NotFound(w, "Photo not found.")
		return
	}
	if err != nil {
		httpx.Internal(w, err)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
