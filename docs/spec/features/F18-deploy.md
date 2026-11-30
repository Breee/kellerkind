# F18 — Deploy

Phase: 5. [architecture.md](../architecture.md) KK-ARCH-06.

## Requirements

- F18-01 `cmd/kellerkind serve` listens `LISTEN`, stores data in `DATA_DIR`.
- F18-02 Dockerfile: node build web → Go `CGO_ENABLED=0` → distroless static, user 1000, port 8080.
- F18-03 Helm chart `charts/kellerkind`: Deployment, Service, Ingress, PVC, Secret (`SESSION_SECRET`, `DATA_KEY`), values for `BASE_URL`, locale.
- F18-04 `make up` / `make down` docker compose with bootstrap admin `admin` / setup link printed in logs.
- F18-05 CI: `go test`, `web` build, image build (no push), Playwright smoke, `helm lint` + template.
- F18-06 Config table in [architecture.md](../architecture.md) KK-ARCH-07 is implemented; missing `SESSION_SECRET` or `DATA_KEY` → process exits 1 with a clear log line.
- F18-07 Health `GET /api/health`.
- F18-08 Backup: `kellerkind backup` writes a consistent SQLite file to `DATA_DIR/backups/kellerkind-<UTC timestamp>.sqlite`, prints its path and notes that `DATA_DIR/photos` must be copied separately.

## Offline

N/A (server).

## Local HTTPS (`make https`)

The plain app is published on host `8088` (8080 is left to other stacks).
`make https` starts a Traefik that owns host 80 (redirect) and 443 and routes by
host name, so `https://kellerkind.local` needs no port. Other local apps share
it through a route file in `local/traefik/` (`examples/local-https/neighbour.yaml`)
with their own certificate. It follows the Wedwise pattern:

- a self-made CA and a server certificate in `local/certs/` with SANs
  `DNS:kellerkind.local`, `DNS:localhost`, `IP:<LAN_IP>`, `IP:127.0.0.1`; the CA
  is reused on repeat runs, so a phone only installs it once;
- mDNS announcement with `avahi-publish -a -R kellerkind.local <LAN_IP>`; `-R`
  omits the reverse entry because a second name may share that address;
- the app starts with `BASE_URL=https://kellerkind.local` and
  `TRUST_PROXY_HEADERS=true`; `SESSION_SECRET` and `DATA_KEY` are generated once
  into `local/.env`;
- `make setup-link` prints the bootstrap admin SPA setup URL; the one-time token
  can be checked at `GET /api/setup/{token}`.

`make down` stops the stack but keeps the named data volume; `make up` and
`make https` are repeatable and reuse it.

## Edge cases

- PVC full: writes fail, `/api/health` stays 200, logs error; no silent SQLite corruption.
- `BASE_URL` with trailing slash is rejected at start.

## GOOD

Same path as Wedwise: `make up` locally, Helm on the cluster, one PVC, one secret.

## DONE

- [ ] `make up` + Playwright login
- [ ] `helm lint` / `helm template` in CI
- [ ] Process refuses to start without secrets
