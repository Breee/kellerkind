---
name: feature
description: Use for ANY Kellerkind feature, enhancement or bug fix, end to end — from issue to deploy. Wraps project-management, feature-ui and feature-backend into one ordered checklist with the rules, design tokens and colors every change must follow.
---

# Building a feature in Kellerkind (end to end)

Follow every step in order. Do not skip; do not invent alternatives to what exists.

## 0. Rules that always apply (from AGENTS.md)
- Spec first. Issues are the truth. Never hack around limitations (stop, document caveat, ask).
- Reuse before building: existing components, packages, libraries first.
- Never deploy a broken version. All required tests pass before deploy.
- Ask before choosing scope the issue does not state; then do not ask again.

## 1. Issue
- Load `project-management`. Issue exists with `type:` label, Phase, GOOD and DONE.
- Read the issue and linked issues fully; build exactly what GOOD/DONE says.

## 2. Spec and decisions
- Update `docs/spec/features/Fxx-*.md` (and nav/architecture references) before code.
- A choice between options gets an ADR in `docs/adr/NNNN-<slug>.md`.
- New library or risky platform API: research + PoC in `pocs/NN-name/` first.

## 3. Build
- UI part: follow `feature-ui`. Backend part: follow `feature-backend`.
- Offline first: inventory data only via the replica (`useReplicaList`, `writeEntity`, `writeItemRevision`). API only for online-only features.

## 4. Design system (consistent look — mandatory)
Use tokens, never raw hex or ad-hoc colors. Defined in `web/src/index.css`.

| Token (Tailwind) | Value | Use for |
|---|---|---|
| `bg-background` | #0b0c0e | page |
| `bg-card` / `Card` | #14161a | grouped content, tables |
| `bg-muted` | #1c1f26 | inputs, inactive controls |
| `text-foreground` | #f4f1ea | primary text |
| `text-muted-foreground` | #9a958b | labels, meta, table headers |
| `text-primary` / `bg-primary` | #c8f54a (lime) | the ONE main action, active nav, links, accent dot |
| `text-warning` | #ffb020 | needs-attention states (e.g. needs name) |
| `text-destructive` | #ff5c5c | delete, errors |
| `border-border` | #292c31 | dividers |

- Fonts: `font-sans` (Inter) body, `font-display` (Geist) titles, `font-mono` (JetBrains) codes/barcodes.
- Screen header: `<p className="eyebrow">` + `<h1 className="display-title">Title<span className="text-primary">.</span></h1>`.
- Layout: section `px-5 pb-28 pt-6`; mobile first; touch targets ≥ 44px; headers never wrap; one primary (lime) button per view, the rest `outline`/ghost.
- Components: shadcn/ui from `web/src/components/ui/` (Table, Card, Button, Input, Badge, Switch, Label; add more with `npx shadcn@latest add`). Icons: lucide only; icon-only buttons need `aria-label` + `title`.
- Text: all strings in `locales/en.ts` and `locales/de.ts`.

## 5. Tests (all must pass)
- Web: `npm run build`, `npm run test:unit`, affected Playwright spec, then full `npm run test:e2e`.
- Go: `make test`, `go vet ./...`; `make smoke` if the served app changed.
- Throttle: `nice -n 19 taskset -c 0-3`. Hand noisy runs to the `verify` agent.

## 6. Review and look
- `review` agent against GOOD/DONE; resolve findings.
- Check the screen visually on the deployed instance (desktop rail + mobile) before saying done.

## 7. Commit, push, deploy
- Commit `<what> (#N)`, push to `origin main`.
- Deploy per AGENTS.md "Live deploy": ask the target; for Kind: build image, `kind load`, `helm upgrade`, `kubectl rollout restart`, verify `/api/health` and the route.
- Close the issue with PROOF and REVIEW comments.
