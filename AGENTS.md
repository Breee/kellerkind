# Kellerkind — Agent Rules

Offline-first storage and pantry tracker: boxes with QR codes, scan to see the content. Dev guide: `docs/development.md` (map, commands, gotchas). Code map: `docs/architecture.md`. Read both before you build or test.

| Path | What |
|---|---|
| `docs/spec/` | Specification: architecture and every feature. Source of truth for behaviour. |
| `docs/adr/` | Decisions (MADR), one file per decision: `NNNN-<slug>.md` |
| `ai-docs/` | Planning and tracking: `phases.md`, `caveats.md`, `upstream/` |
| `pocs/NN-name/` | Proofs of concept (run script, README with result) |
| `.opencode/skills/project-management/` | Issue types, project fields, GOOD/DONE/PROOF/REVIEW workflow |
| `.opencode/skills/feature/` | End-to-end feature checklist: rules, steps, design tokens and colors (start here) |
| `.opencode/skills/feature-ui/` | How to build a UI feature (screens, components, offline writes) |
| `.opencode/skills/feature-backend/` | How to build a backend feature (Go handlers, storage, API) |

## Stack

- **Backend:** Go 1.26, SQLite, single binary that embeds the SPA (`cmd/kellerkind`).
- **Frontend:** React 19, TanStack Router and Query, Tailwind v4, shadcn/ui (`web/src/components/ui/`, lucide icons), IndexedDB (`idb`) replica for offline data.
- **Tests:** Go `go test`/`go vet`, Vitest, Playwright against the built bundle.

## Hard rules

1. **Spec first.** Behaviour lives in `docs/spec/` and is defined before it is built. A behaviour change updates the spec in the same commit series. A choice between options gets an ADR in `docs/adr/`.
2. **Never hack around limitations.** If a browser, library or tool limits you, stop. Do not disable checks, add retries that hide the error, or copy and patch library code. Then:
   1. Add a `ai-docs/caveats.md` entry (C-number) with the exact symptom and versions.
   2. Check upstream: a newer version that fixes it (try it in a PoC), else an open issue or PR (link it), else a bug report at `ai-docs/upstream/<project>-<slug>.md`.
   3. Tell the user and let them decide. A documented config option needs user approval as an ADR first.
3. **Research and PoC before building.** Read the docs of any library or tool you build on, and put the sources in the issue. Show it works in `pocs/NN-name/` before it goes into the app. This applies above all to offline storage, sync and QR scanning.
4. **Reuse before building.** Use existing components and libraries before writing your own. Every feature starts with the `feature` skill (all steps, rules, colors); it points to `feature-ui` and `feature-backend`.
5. **Issues are the truth.** Every work item has a GitHub issue before work starts, with one `type:` label (feature, enhancement, bug, security, caveat, upstream) and a Phase (plus Severity for bug, security, caveat). It is on project 4 (https://github.com/users/Breee/projects/4). Milestones are not used. Load the `project-management` skill before creating, starting or closing work.
   - The issue body states **GOOD** (target quality bar) and **DONE** (checkable exit criteria).
   - Commits use `<what> (#N)`. Push to `origin main` after each closed issue.
   - Closing needs a **PROOF** comment (commits, exact commands, decisive output) and a **REVIEW** comment (subagent findings and how they were resolved).
   - Status changes (blocked, postponed, moved, not planned) are reflected at once in project fields, the `status:blocked` label, and a comment with the reason.

## Efficiency

- Hand off noisy work to the project agents in `.opencode/agents/`: `verify` runs builds and tests and returns only counts and failures. `review` checks a change against the issue's GOOD/DONE, read-only.
- Throttle builds and tests: `nice -n 19 taskset -c 0-3`.
- Run `npm run build` before Playwright, because e2e tests the built bundle.
- Run only the affected specs first, then the full suite once.
- Filter output and read files in line ranges. Keep replies short.

## Live deploy (local)

- **Never deploy a broken version. All required tests must pass before deployment. No exceptions. A failed test means fix it and continue; never stop to ask whether to continue.**
- Always ask the user which local target they prefer before deploying: **Docker Compose**, a **new Kind cluster**, or an **existing Kind cluster**. Do not assume Docker is the default or create/select a cluster without confirmation.
- After app changes: `npm run build` first. For Docker Compose, run `make https` from the repo root to rebuild and restart `https://kellerkind.local` (docker compose `up -d --build`, shared Traefik, mDNS/avahi).
- For a new Kind cluster, confirm its name and Traefik setup with the user. For an existing cluster, verify its context, release, PVC, and secrets first. Build the image, run `kind load docker-image kellerkind:local --name <cluster>`, and upgrade the existing Helm release without replacing its claim or secrets. Use the existing Traefik and hostname conventions.
- Restart before verifying the running system. Check `GET /api/health`: a local build reports `"version":"dev"`, so a release tag there means the wrong image is running.
