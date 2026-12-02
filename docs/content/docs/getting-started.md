---
title: Getting started
weight: 1
description: Run Kellerkind with Docker, create the first admin, open it on a phone.
---

Kellerkind is one Go binary with SQLite and the web app built in. Docker Compose is the quickest way to run it.

## Run locally

```sh
make up          # http://localhost:8088 — data in the kellerkind-data volume
make setup-link  # prints the admin setup URL (or creates admin if missing)
make logs
make down        # keeps the data volume
```

Open the setup link, set the admin password, and log in.

## Phones on the LAN (HTTPS)

Camera access and app install need HTTPS. `make https` serves `https://kellerkind.local`:

```sh
make https
```

- A local CA and a certificate for `kellerkind.local`, `localhost`, the LAN IP and `127.0.0.1` are created in `local/certs/`. The CA is reused on later runs.
- The name is announced via mDNS (`avahi-publish`).
- Install `local/certs/ca.crt` on each phone before opening the site.
- Secrets (`SESSION_SECRET`, `DATA_KEY`) are generated once into `local/.env`.
- Override with `make https HTTPS_HOST=... LAN_IP=... HTTPS_PORT=...`.

## Cluster

A Helm chart lives in [`charts/kellerkind`](https://github.com/Breee/kellerkind/tree/main/charts/kellerkind). Releases publish the image `ghcr.io/breee/kellerkind`, the chart `oci://ghcr.io/breee/charts/kellerkind` and server binaries.

The process refuses to start without `SESSION_SECRET` and `DATA_KEY`. Health check: `GET /api/health`.

## Backup

`kellerkind backup` writes a consistent SQLite file to `DATA_DIR/backups/` and prints its path. Copy `DATA_DIR/photos` separately.
