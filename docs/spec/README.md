# Kellerkind specification

Source of truth for behaviour. A change of behaviour changes these files in the same commit series. Options become [ADRs](../adr/). Claims that are not yet proven are marked **PoC**.

Issue: [#1](https://github.com/Breee/kellerkind/issues/1). Phases: [`ai-docs/phases.md`](../../ai-docs/phases.md).

## Product

Kellerkind is a household inventory. A QR code on a box maps to what is inside. The app works in a cellar with no internet and syncs when a device is back online.

One installation = one household. Several people share the same inventory. Each person has a login.

## Scope (v1)

- Custom sections (Food, Clothes, Camping, …)
- Locations (where a box sits)
- Boxes with QR codes (pre-printed blanks and per-box labels)
- Items in boxes: name, quantity, unit, expiry, product barcode, photo
- Camera scan of box QR and of product barcodes
- Photos of boxes and items
- German and English UI
- Offline-first PWA, sync on reconnect
- Auth like Wedwise: no public sign-up, setup links, passkeys, optional TOTP, sessions, account page
- One Go binary, SQLite, embedded React SPA, Docker + Helm

## Non-goals (v1)

- Multi-tenant / several households on one process
- Public sign-up, OIDC, or an identity provider
- CLI device-code login (`gh auth login --web` style)
- Shopping lists, recipes, meal plans
- Sharing a box with people outside the household
- Native iOS/Android apps (PWA only)
- End-to-end encryption of the replica
- Automatic reordering / integrations with shops

## Glossary

| Term | Meaning |
|---|---|
| Household | The one tenant of an installation. All members see the same data. |
| Member | A signed-in user with role `admin` or `member`. |
| Section | A user-defined grouping of boxes (Food, Clothes, …). |
| Location | A place in the house (room / shelf / position). Tree. |
| Box | A physical container with one QR code. |
| Item | One kind of thing in a box (name + quantity, optional extras). |
| Code | Short public id printed as QR. Not the internal ULID. |
| Replica | Full inventory copy in the browser (IndexedDB). |
| Mutation | One local change waiting to be applied on the server. |
| Setup link | One-time URL (7 days) to set password or passkey. Hash stored only. |

## Files

| File | What |
|---|---|
| [architecture.md](architecture.md) | Process, stack, deploy, clients |
| [data-model.md](data-model.md) | Entities, ids, invariants |
| [sync.md](sync.md) | Offline replica, mutation log, conflicts |
| [api.md](api.md) | HTTP API |
| [security.md](security.md) | Auth, sessions, passkeys, setup links, TOTP |
| [ui.md](ui.md) | Design system, navigation, v0.dev prompt |
| [../v0/](../v0/) | v0.dev dump: screens + tokens (look only) |
| [pocs.md](pocs.md) | Proofs of concept required before build |
| [features/](features/) | One file per feature, numbered requirements |

### Features

| File | Phase | Feature |
|---|---|---|
| [F01-pwa-shell.md](features/F01-pwa-shell.md) | 2 | App shell, PWA, install |
| [F02-auth.md](features/F02-auth.md) | 2 | Login, passkeys, TOTP, sessions |
| [F03-users.md](features/F03-users.md) | 2 | User admin, setup links |
| [F04-i18n.md](features/F04-i18n.md) | 2 | German and English |
| [F05-account.md](features/F05-account.md) | 2 | Own account, devices, 2FA, passkeys |
| [F06-sections.md](features/F06-sections.md) | 3 | Custom sections |
| [F07-locations.md](features/F07-locations.md) | 3 | Location tree |
| [F08-boxes.md](features/F08-boxes.md) | 3 | Boxes CRUD |
| [F09-qr-codes.md](features/F09-qr-codes.md) | 3 | Codes, print, assign |
| [F10-scan.md](features/F10-scan.md) | 3 | Camera scan of box QR |
| [F11-items.md](features/F11-items.md) | 3 | Items in a box |
| [F12-expiry.md](features/F12-expiry.md) | 4 | Best-before dates |
| [F13-photos.md](features/F13-photos.md) | 4 | Photos of boxes and items |
| [F14-barcode.md](features/F14-barcode.md) | 4 | Product barcode + Open Food Facts |
| [F15-search.md](features/F15-search.md) | 4 | Search item → box + location |
| [F16-print.md](features/F16-print.md) | 4 | Print sheets of labels |
| [F17-sync-ui.md](features/F17-sync-ui.md) | 3 | Offline banner, pending queue, conflicts |
| [F18-deploy.md](features/F18-deploy.md) | 5 | Binary, Docker, Helm, config |
| [F19-plan.md](features/F19-plan.md) | 5 | Plan of a room from above and of a shelf from the front, as a grid of blocks |
| [F20-item-types.md](features/F20-item-types.md) | 4 | Item types, add sheet that fills a box in one go, remembered barcodes |
| [F21-tour.md](features/F21-tour.md) | 4 | Guided tour on first visit, replay in Konto |
| [F22-compartments.md](features/F22-compartments.md) | 4 | Compartments in a box (freezer drawers); item names one |

## Decisions already taken

| ADR | Decision |
|---|---|
| [0001](../adr/0001-project-name-is-kellerkind.md) | Name is Kellerkind |
| [0002](../adr/0002-go-sqlite-embedded-spa.md) | Go + SQLite + embedded SPA, like Wedwise |
| [0003](../adr/0003-one-household-several-users.md) | One household, several users |
| [0004](../adr/0004-offline-first-indexeddb-sync.md) | Browser replica + mutation sync |
| [0005](../adr/0005-qr-blank-and-per-box.md) | Blank codes and per-box labels |
| [0006](../adr/0006-auth-copied-from-wedwise.md) | Setup links, passkeys, TOTP, sessions |
| [0007](../adr/0007-react-tanstack-shadcn.md) | React, TanStack, shadcn, Tailwind v4 |
| [0008](../adr/0008-german-and-english.md) | UI in `de` and `en` |
| [0009](../adr/0009-rich-items.md) | Expiry, photos, barcodes, locations |
| [0010](../adr/0010-lww-per-entity.md) | Last-write-wins per entity, tombstones |
| [0011](../adr/0011-cellar-sessions.md) | Long sessions so a cellar trip does not expire |
| [0012](../adr/0012-zxing-wasm-decoder.md) | zxing-wasm decodes QR and product barcodes, self-hosted wasm |
| [0013](../adr/0013-idb-replica.md) | idb wraps the IndexedDB replica; Web Locks, one syncing tab |
| [0014](../adr/0014-csp-wasm-unsafe-eval.md) | CSP allows WebAssembly compilation for the scanner |
| [0015](../adr/0015-memorable-codes.md) | Codes are word slugs or chosen by the user |
| [0016](../adr/0016-item-types.md) | Item type lives on the section; barcodes are remembered from the household's own items |
| [0017](../adr/0017-plan-is-a-grid-of-blocks.md) | The plan is a grid of blocks stored on the location |
| [0018](../adr/0018-stack-order-from-placed-at.md) | A stack orders its boxes by when they were placed |
| [0019](../adr/0019-room-size-in-cells.md) | A room has its own size in cells |

## Open decisions

None that block the spec. Library choices below are **PoC**, not product decisions:

- IndexedDB wrapper (Dexie vs `idb` vs TanStack DB)
- Service worker (vite-pwa / Workbox)
- QR decode (BarcodeDetector vs zxing / html5-qrcode)
- Print (browser print CSS vs a PDF library)

Those are chosen in the matching PoC, then recorded as ADRs if more than one option remains.

## Requirement ids

`KK-<AREA>-<NN>` in architecture files. `F<NN>-<MM>` in feature files. Every MUST in a feature file has an id.
