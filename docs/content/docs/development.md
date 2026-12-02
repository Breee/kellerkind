---
title: Development
weight: 3
description: Code map, commands and workflow for people who work on Kellerkind.
---

A Go server (`cmd/kellerkind`, `internal/`) serves a React PWA (`web/`) embedded from `web/dist`. Data lives offline-first in IndexedDB (`web/src/replica/`) and syncs to the server; the server decides conflicts by last write wins per entity.

Full details: [development guide](https://github.com/Breee/kellerkind/blob/main/docs/development.md) and [architecture](https://github.com/Breee/kellerkind/blob/main/docs/architecture.md).

## Commands

| Task | Command (in `web/` unless noted) |
|---|---|
| Dev server | `npm run dev` |
| Build + typecheck | `npm run build` |
| Unit tests | `npx vitest run` |
| e2e | `npx playwright test --reporter=line` |
| Go tests | `make test` (repo root) |
| Docs site | `make docs` / `make docs-serve` (repo root) |

e2e runs the **built** bundle: run `npm run build` before Playwright.

## Workflow

1. Issue with GOOD, DONE and a PROOF plan on the [project board](https://github.com/users/Breee/projects/4).
2. Spec (`docs/spec/`) first; an ADR (`docs/adr/`) for a choice.
3. Code and tests, then a review against GOOD/DONE.
4. Commit `<what> (#N)`, push, PROOF + REVIEW comment, close.

## This site

Source: `docs/hugo.yaml` and `docs/content/` (Hugo + [Hextra](https://imfing.github.io/hextra/)). Spec, ADRs and architecture stay in the repo and are linked, not copied. A push to `main` that touches `docs/` deploys to GitHub Pages.
