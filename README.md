# Kellerkind

Offline-first storage and pantry tracker. Put a QR code on a box, scan it, see what is inside.

One household, several people. Works in a cellar with no internet and syncs later.

Status: specification. Do not build features until the matching PoC exists.

- Spec: [`docs/spec/`](docs/spec/)
- Decisions: [`docs/adr/`](docs/adr/)
- Project: [github.com/users/Breee/projects/4](https://github.com/users/Breee/projects/4)

## Screenshots

Mock-data previews of the main workflows are in [`docs/screenshots/`](docs/screenshots/).

- Phone overview: [`docs/screenshots/phone-boxes.png`](docs/screenshots/phone-boxes.png)
- Desktop box overview: [`docs/screenshots/desktop-boxes.png`](docs/screenshots/desktop-boxes.png)
- Box detail: [`docs/screenshots/desktop-box-detail.png`](docs/screenshots/desktop-box-detail.png)
- Add item sheet: [`docs/screenshots/desktop-add-item.png`](docs/screenshots/desktop-add-item.png)
- Scan flow: [`docs/screenshots/desktop-scan.png`](docs/screenshots/desktop-scan.png)
- Print label: [`docs/screenshots/print-label.png`](docs/screenshots/print-label.png)

## Run locally

```sh
make up          # http://localhost:8088 — data in the kellerkind-data volume
make setup-link  # prints the admin setup URL (or creates admin if missing)
make logs
make down        # keeps the data volume
```

For phones on the LAN, use the HTTPS variant. Its proxy owns host 80 and 443 and
routes by host name:

```sh
make https       # https://kellerkind.local
```

It generates a local CA plus a certificate for `kellerkind.local`, `localhost`,
the LAN IP and `127.0.0.1` in `local/certs/`, reusing the CA on later runs, and
announces the name with `avahi-publish -a -R` (no reverse entry: another name
already owns it). Install `local/certs/ca.crt` on each phone before opening the
site. Secrets are generated once into `local/.env` (gitignored). Override hosts
with `make https HTTPS_HOST=... LAN_IP=... HTTPS_PORT=...` and the plain port
with `APP_PORT=...`.

Another local app can share the proxy: copy `examples/local-https/neighbour.yaml`
to `local/traefik/`, put that app's certificate into `local/certs/`, and stop the
app's own proxy. Traefik picks the file up without a restart.
