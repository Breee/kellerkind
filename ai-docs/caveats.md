# Caveats

Known gaps, risks and limits. One entry per caveat, numbered `C-NN`, each with a `type:caveat` issue.

| C | Symptom | Versions | Severity | Issue |
|---|---|---|---|---|
| C-01 | Passkey setup fails at server start when `BASE_URL` uses an IP address: `kellerkind: configure passkeys: error occurred validating the configuration: field 'RPID' is not a valid domain string: the value must be a domain and not an IP address`. The WebAuthn relying-party ID must be a hostname (e.g. `localhost` or a real domain), so installations addressed only by raw IP cannot use passkeys. Symptom seen with `BASE_URL=http://127.0.0.1:8093`, Go 1.26.3, `github.com/go-webauthn/webauthn` (version in go.mod). E2E therefore runs the server on `http://localhost:8093`. | Go 1.26.3, go-webauthn v0.18.2 (go.mod), 2026-11-29 | medium | (to be filed as `type:caveat`) |
