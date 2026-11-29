// Package web embeds the built single page application.
package web

import (
	"embed"
	"io/fs"
)

// dist/.gitkeep is committed so `go:embed all:dist` works on a clean checkout
// (go test without a frontend build); the real SPA is built by Vite into dist.
//
//go:embed all:dist
var distFS embed.FS

// DistFS returns the embedded SPA build output rooted at dist.
func DistFS() (fs.FS, error) {
	return fs.Sub(distFS, "dist")
}
