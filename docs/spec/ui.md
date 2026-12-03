# UI

ADR [0007](../adr/0007-react-tanstack-shadcn.md). Features [F01](features/F01-pwa-shell.md), [F04](features/F04-i18n.md). Style: **very modern**, phone-first, usable with cold hands in a dim cellar. Not rustic, not pantry-kitsch, not generic SaaS indigo.

## KK-UI-01 — Design tokens

| Token | Value |
|---|---|
| Background | `#0B0C0E` (ink) |
| Surface | `#14161A` elevated, `#1C1F26` cards |
| Text | `#F4F1EA` (warm paper) |
| Mute | `#9A958B` |
| Accent | `#C8F54A` (acid lime) — scan, primary CTA, QR |
| Danger | `#FF5C5C` |
| Warning | `#FFB020` (expiry) |
| Font display | `Syne` (or `Geist` if Syne is awkward in UI) 600–800 |
| Font body | `Geist` / `Inter` variable |
| Radius | 20 px cards, 999 px pills / big buttons |
| Tap target | hit area min 44 × 44 px on the phone (390 px wide). The visible shape may be smaller (the switch is 32 px high). Checked by `web/e2e/targets.spec.ts`. Was 48 px; lowered to 44 px by owner decision in #43 (WCAG 2.5.5 / iOS size), so that rows with several actions still fit. |

Dark is default. Light theme is not v1.

Motion: 150–250 ms, no bounce on lists, camera shutter is the only playful motion.

Brand assets (delivered files, not redrawn): the scan mark (three corner brackets and a filled square, lime on `#0B0C0E`) is the favicon (`favicon.svg`, `.ico`, 16, 32), the apple-touch icon and the manifest icons 192, 512 and maskable 512. The logo (mark + wordmark) is the brand in the phone top bar, the desktop rail, the login and setup screens and the README (dark and light file). The top bar shows the brand once: the household name stands under the logo only when it is set and is not "Kellerkind"; the bar is at most 56 px high on the phone. The scan start button shows the animated scan mark for box labels and the scan-label icon for product barcodes. Empty states carry an icon: no boxes (open box), box without items (add item), search prompt and no result (search), nothing to expire (saved), no locations (put away). The animations play once and not at all with `prefers-reduced-motion`.

## KK-UI-02 — Navigation (phone)

Bottom bar, four items:

| Item | Route | Icon |
|---|---|---|
| Scan | `/scan` | camera |
| Boxes | `/boxes` | grid |
| Search | `/search` | search |
| More | `/more` | menu |

`/scan` is the home after login. Desktop: the left rail lists every screen and has no "Mehr": Scannen, Boxen, Suche, Plan (`/plan`), Verfallsdaten (`/expiry`), Etiketten drucken (`/print`), Kategorien (`/more/sections`), Konto & Sicherheit (`/more/account`), Benutzer (`/more/users`), Einstellungen (`/more/settings`). The rail ends with a sign-out button ("Abmelden") at its bottom. The phone bottom bar keeps its four items. Plus denser tables.

Admin-only screens (Benutzer, Einstellungen) are listed in "Mehr" and in the desktop rail only for admins; a non-admin never sees them.

## KK-UI-08 — Widths and breakpoints

- Below 768 px: phone column, bottom nav.
- From 768 px: left rail. Reading and form screens (scan, search, expiry, more, print settings, login) are centred at up to 760 px. The box grid and the box page use up to 1400 px.
- The plan page uses the wide column. From 1024 px a room plan stands on the left and the palette, the places that are not on the plan and the key hints on the right (280 px); in edit mode the page does not scroll at 1440 × 900.
- Box grid columns: 2 on phone, 3 from 768 px, 4 from 1024 px, 5 from 1280 px.
- Box page from 1024 px: items left, photo and label right.
- Filter chips wrap; they never scroll sideways.
- A row in a settings list (sections, places) shows at most two actions. The main one (edit) is visible; the others sit behind one "more" button that opens a sheet with the row's name as title and one worded button per action. A destructive action stands last, apart and in the danger colour. An action that is refused says why inside that sheet. An item row in a box keeps its quantity stepper and delete, and a user is a card with worded buttons; both are not such rows. A switch carries a visible word for its state.
- Names on a box card, an item row and a plan block wrap to two lines at word boundaries. A word is cut only when it is longer than the line. A plan block is as big as its cells: it shows as much of the name as fits in two lines, and the full name is the title of its sheet. Below 768 px the quantity controls of an item row stand below the name, so the name has the full width.
- Print output does not depend on the screen width.

## KK-UI-03 — Routes

| Path | Page |
|---|---|
| `/login` | passkey first |
| `/setup/$token` | password or passkey |
| `/scan` | live camera, shutter, last scans |
| `/b/$code` | QR landing / box |
| `/boxes` | filter by section, location |
| `/boxes/$id` | box + items |
| `/boxes/$id/print` | one label |
| `/search` | |
| `/expiry` | soon / expired |
| `/print` | blank sheets + selected boxes |
| `/more` | sections, places, account, users (admin), settings (admin) |
| `/more/account` | |
| `/more/users` | admin |
| `/more/settings` | admin: all instance settings (household name, default language) |
| `/more/sections` | |
| `/plan` | places: buildings and their rooms |
| `/plan/$id` | plan of a room or shelf |

## KK-UI-04 — Empty and error

- First household: admin setup link from CLI logs. SPA empty states say what to tap next (print blanks / add box).
- Offline: lime dot hidden, mute pill "Offline" in the top bar, pending count.
- Camera denied: copy how to re-enable, and a field to type the code.

## KK-UI-05 — Language

Every chrome string from i18n dictionaries. User locale from account, else `DEFAULT_LOCALE`, else `de`. Dates: `de-DE` / `en-GB`. Quantities: decimal comma in `de`.

## KK-UI-06 — v0.dev prompt

Paste as one prompt. Ask v0 for **screens only** (no backend). Then copy the look into `web/` with our stack.

```
Design a production-quality mobile-first PWA UI called Kellerkind: a household storage tracker. People stick QR codes on boxes in a cellar and scan them to see what is inside.

Aesthetic: very modern, not rustic, not cute pantry. Dark editorial tech. Background #0B0C0E, surfaces #14161A / #1C1F26, text #F4F1EA, muted #9A958B, accent acid lime #C8F54A, danger #FF5C5C, warning #FFB020. Display type Syne extra-bold, body Geist or Inter. Huge type, lots of air, 20px radii, pill CTAs, 44px tap targets minimum. No indigo, no Inter-only SaaS look, no brown wood, no clip-art boxes. Subtle grain optional. Motion short and precise.

App chrome: bottom nav Scan / Boxes / Search / More. Top bar: wordmark "Kellerkind", tiny household name, offline pill, pending-sync count.

Build these screens in German (UI copy in German), iPhone 14 width, with realistic sample data (Food / Clothes / Camping, boxes in Keller and Dachboden):

1. Login — lime "Mit Passkey anmelden" primary; secondary "Mit Passwort". No marketing hero.
2. Scan — full-bleed camera viewfinder with a thin lime rounded rect, shutter button, last 3 scanned boxes as a film strip. Status "Offline" visible.
3. Box detail — large title, code chip, section pill, location path "Keller / Regal 2 / Links", photo, notes, item list with qty + expiry warning dots, sticky "+ Artikel" and "Etikett drucken".
4. Boxes grid — section filter chips, cards with photo thumbnail or lime QR glyph, item count.
5. Search — large field, results grouped, each line: item name → box name → location.
6. Expiry — two groups: Abgelaufen, Bald (7 Tage), warning color only on dates.
7. Print blanks — A4 preview of 24 QR stickers, lime codes, "24 Codes auf Vorrat drucken".
8. Account — passkeys list, sessions, TOTP, locale de/en.

Empty states with one obvious next action. Component set: shadcn-like buttons, cards, pills, sheets, toasts. Light theme not needed. Export as a React + Tailwind app.
```

## KK-UI-07 — v0 dump

The generated mock lives in [`docs/v0/`](../v0/). It is a look reference, not a dependency. Tokens in `docs/v0/globals.css` match KK-UI-01. Rebuild screens on Vite + TanStack; do not run the Next app. Keep/drop list and spec mismatches: [`docs/v0/README.md`](../v0/README.md).
