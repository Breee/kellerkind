---
name: feature-ui
description: Use before building or changing any Kellerkind UI feature — screens, routes, components, tables, forms, offline writes. Defines the component reuse rule, data access, i18n, and required tests.
---

# Building a UI feature

Stack: React 19, TanStack Router (file routes) and Query, Tailwind v4, shadcn/ui (new-york, lucide), IndexedDB replica (`idb`).

## 1. Before writing code
- Spec first: update `docs/spec/features/Fxx-*.md`. Read `docs/architecture.md`.
- Look for what exists: `web/src/components/ui/`, `web/src/components/`, `web/src/lib/`.
- Missing primitive? Add it from shadcn: `npx shadcn@latest add <name>` (run in `web/`). Check the diff: new deps in `package.json` and imports must match the project (`cn` from `@/lib/utils`, single quotes). A broken generator result is reported, not patched around.
- Never hand-write primitives (`<table>`, `<button>`, dialogs, menus, tabs) when a component exists.

## 2. Building
- Routes: `web/src/routes/<name>.tsx` with `createFileRoute`; the route tree regenerates on build. Top-level screens use top-level paths (`/barcodes`), not `/more/...`.
- Navigation: add the entry to `web/src/lib/nav.ts` (rail) and the icon in `components/layout/Nav.tsx`.
- Inventory data: read with `useReplicaList`, write with `writeEntity`/`writeItemRevision` from `@/replica/db`. Never call the API for inventory data. Online-only features (auth, settings, lookup) use `api.ts`.
- Strings: every text in `web/src/locales/en.ts` and `de.ts`. No literal UI text.
- Layout: mobile first, 44px touch targets, icons from lucide, headers that do not wrap, compact controls.

## 3. Tests (all must pass before deploy)
- `npm run build` (type check + route tree), then Vitest `npm run test:unit`.
- Playwright on the built bundle: affected spec first, then the full suite once.
- Verify the screen visually against the deployed instance before reporting done.
