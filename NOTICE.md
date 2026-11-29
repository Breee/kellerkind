# Notice

The following packages were ported from [Wedwise](https://github.com/Breee/wedwise) (MIT, Julian Wachter) and adapted to Kellerkind:

- `internal/configuration`
- `internal/database`
- `internal/httpx`
- `internal/middleware` (logging, rate limit, security headers)
- `internal/sealed`
- `internal/tokens`
- `internal/auth` (sessions, login, lockout, passwords, permissions, middleware)
- `internal/twofactor` (TOTP parts)
- `internal/users`
- `internal/server` (server setup, manifest, SPA fallback)
- `internal/version`
- `cmd/kellerkind/main.go`
- `web/embed.go`
