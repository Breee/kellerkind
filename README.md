<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-on-dark.svg">
  <img src="docs/assets/logo-on-light.svg" alt="Kellerkind" width="320">
</picture>

Offline-first storage and pantry tracker. Put a QR code on a box, scan it, see what is inside.

One household, several people. Works in a cellar with no internet and syncs later.

- Documentation: [breee.github.io/kellerkind](https://breee.github.io/kellerkind/)
- Spec: [`docs/spec/`](docs/spec/)
- Decisions: [`docs/adr/`](docs/adr/)
- Project: [github.com/users/Breee/projects/4](https://github.com/users/Breee/projects/4)

## Screenshots

Captured from the running app with demo data (`cd web && npm run screenshots`).

| Boxes | Box | Add items |
|---|---|---|
| ![Boxes](docs/screenshots/phone-boxes.png) | ![Box](docs/screenshots/phone-box.png) | ![Add items](docs/screenshots/phone-add.png) |

| Scan | Expiry | Search |
|---|---|---|
| ![Scan](docs/screenshots/phone-scan.png) | ![Expiry](docs/screenshots/phone-expiry.png) | ![Search](docs/screenshots/phone-search.png) |

| Print | Plan |
|---|---|
| ![Print labels](docs/screenshots/phone-print.png) | ![Plan](docs/screenshots/phone-plan.png) |

Desktop:

![Boxes](docs/screenshots/desktop-boxes.png)
![Box](docs/screenshots/desktop-box.png)
![Add items](docs/screenshots/desktop-add.png)
![Scan](docs/screenshots/desktop-scan.png)
![Expiry](docs/screenshots/desktop-expiry.png)
![Search](docs/screenshots/desktop-search.png)
![Plan](docs/screenshots/desktop-plan.png)
![More](docs/screenshots/desktop-more.png)
![Print labels](docs/screenshots/desktop-print.png)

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
