# 0026 — OpenAPI document and embedded Swagger UI

Status: accepted (2026-12-22). Adds KK-API-08. Issue: #93.

## Context

The HTTP API is described in prose (`docs/spec/api.md`). Developers and agents need a machine-readable description and a browsable reference. Loading Swagger UI from a CDN would make the page depend on the network and leak browsing to a third party.

## Decision

- Hand-written `internal/apidocs/openapi.yaml` (OpenAPI 3.0), embedded in the binary. It is the source of truth for the public shape; `api.md` stays the narrative.
- Swagger UI assets (swagger-ui-dist 5.36.0) are vendored under `internal/apidocs/swagger/` and embedded. No CDN.
- Served unauthenticated at `/api/openapi.yaml` and `/api/docs`.
- A Go test checks that each `/api` route registered by the router has a documented method and path.

## Consequences

Adding an endpoint needs an OpenAPI entry in the same change; the test enforces it. The Swagger UI bundle adds about 2 MB to the binary. Upgrading Swagger UI means replacing the vendored files and recording the version here.
