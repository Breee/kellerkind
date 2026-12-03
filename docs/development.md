# Development

Code overview: [architecture.md](architecture.md).

Go server (`cmd/kellerkind`, `internal/`) serves a React PWA (`web/`) that is embedded from `web/dist` (`web/embed.go`). Data lives offline-first in IndexedDB (`web/src/replica/`) and syncs to the server.

## Map

| Path | What |
|---|---|
| `docs/spec/` | Behaviour, source of truth. `ui.md` + `features/FNN-*.md` (requirement ids `FNN-NN`, `KK-UI-NN`) |
| `docs/adr/` | Decisions, `NNNN-slug.md` |
| `docs/content/`, `docs/hugo.yaml` | Docs site (Hugo Hextra) published to https://breee.github.io/kellerkind/ |
| `internal/` | Go: `inventory` (sync, codes), `auth`, `users`, `server`, `database` |
| `migrations/` | SQL migrations |
| `web/src/routes/` | Screens (TanStack file routes; `routeTree.gen.ts` is generated) |
| `web/src/components/` | UI; `Plan.tsx` (plan editor), `Shelf.tsx`, `BoxView.tsx`, `LocationPicker.tsx`, `Sheet.tsx` |
| `web/src/replica/` | Local DB, sync, validation |
| `web/src/locales/` | `de.ts`, `en.ts` (parity is unit-tested) |
| `web/e2e/` | Playwright; `helpers.ts`, `targets.spec.ts` (44 px audit) |
| `ai-docs/` | Phases, caveats, upstream reports |

## Commands

Run heavy commands throttled: `nice -n 19 taskset -c 0-3 <cmd>`.

| Task | Command (in `web/` unless noted) |
|---|---|
| Dev server | `npm run dev` |
| Build + typecheck | `npm run build` |
| Unit tests | `npx vitest run` |
| e2e, one file | `npx playwright test e2e/<file>.spec.ts --reporter=line` |
| e2e, all | `npx playwright test --reporter=line` |
| Doc screenshots | `npm run screenshots` (writes `docs/screenshots/`) |
| Captures of all audited states | `TARGETS_SHOTS=<dir> npx playwright test e2e/targets.spec.ts` |
| Go tests | `make test` (repo root) |
| Local HTTPS deploy | `make https` (repo root; `kellerkind.local`, mDNS, local CA in `local/certs/`) |
| Docs site | `make docs` (build) / `make docs-serve` (preview on :1399; repo root, needs Hugo extended + Go) |

## Gotchas

- e2e runs the **built** bundle: the test server (`go run ./cmd/kellerkind serve`, port 8092, see `e2e/global-setup.ts`) embeds `web/dist`. Run `npm run build` after every app change, before Playwright.
- Only one Playwright run at a time: they share port 8092.
- One test server and one user for the whole run; specs share data. Restore shared state (for example the household name) in `finally`.
- `web/e2e/` holds a large `.server.log`; limit greps to `*.ts`.
- Viewport is 390×844 (phone). Every control needs a 44×44 px hit area; `targets.spec.ts` fails otherwise.
- New text goes into both `de.ts` and `en.ts`.

## Releases

- `Cut Release` (`.github/workflows/cut-release.yml`) runs every Monday 06:00 UTC and on manual dispatch (`bump`: patch/minor/major, `prerelease`, `force`). It skips when nothing under `cmd/ internal/ web/ go.mod go.sum Dockerfile charts/` changed since the last stable tag, otherwise it tags the next semver and dispatches `release.yml`.
- `Release` (`.github/workflows/release.yml`) runs on `v*` tags and dispatch. It runs CI, then publishes the signed multi-arch GHCR image, the Helm chart, binaries and the GitHub Release.
- Renovate (`renovate.json`): minor, patch and digest updates automerge after 3 days (`minimumReleaseAge`); major updates wait for approval.

## Workflow

1. Issue exists (GOOD, DONE, PROOF plan), on project 4, Status In Progress. See `.opencode/skills/project-management/`.
2. Spec (and ADR for a choice) first.
3. Code, then e2e for each DONE item.
4. Verify: build, vitest, the affected specs, then the full suite once.
5. Review by a subagent against GOOD/DONE.
6. Commit `<what> (#N)`, push, PROOF + REVIEW comment, close, Status Done.

## Token-efficient habits

- Read with `grep` + line ranges, not whole files; `Plan.tsx` is long.
- Filter output at the source: `--reporter=line`, `| grep -A20 Error`, `| tail -5`.
- Rerun only failing tests (`file.spec.ts:LINE`) before the full suite.
- A failure that passes alone was caused by load; check this before you debug it.
- Write long issue comments to a file and post them with `gh issue comment N -F file`.
- Hand big, self-contained work to a subagent with a complete brief.
