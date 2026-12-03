# F01 — App shell, PWA, install

Phase: 2. Depends: none. PoC: `01-offline-replica` (cache), `02-qr-camera` later. [ui.md](../ui.md), [architecture.md](../architecture.md).

## Summary

Installable web app. After first load on a network, the chrome and JS load from the service worker with no radio.

## Requirements

- F01-01 SPA routes in [ui.md](../ui.md) KK-UI-03 exist as TanStack file routes. Unknown paths render a 404 with a link to Scan.
- F01-02 Web app manifest: name Kellerkind, display standalone, theme `#0B0C0E`, icons 192, 512 and maskable 512 (scan mark, see ui.md KK-UI-01).
- F01-03 Service worker precaches app shell (JS/CSS/fonts/icons/i18n). Inventory data is IndexedDB, not the SW cache.
- F01-04 Reload while offline shows the last shell, not the browser dinosaur, if the SW was installed.
- F01-05 `make up` serves the app at `/` with the Go embed (Phase 2 may use Vite dev; DONE for the feature is embed).
- F01-06 Bottom nav on phone, left rail ≥768 px. The rail lists every screen and has no "Mehr" ([ui.md](../ui.md) KK-UI-02). Admin-only screens (Benutzer, Einstellungen) are listed in the rail only for admins. From 768 px the content is not a phone column: reading and form screens are centred at up to 760 px, the box grid and the box page use up to 1400 px (grid 3 columns ≥768, 4 ≥1024, 5 ≥1280; box page ≥1024 px: items left, photo and label right). Filter chips wrap instead of scrolling. Print output does not depend on the screen width.
- F01-07 Signed-out users only see login/setup. Signed-in users hitting `/login` go to `/scan`.
- F01-08 While the app does not run installed (not `display-mode: standalone`), the top bar shows an install button. If the browser made an install offer (`beforeinstallprompt`, Android and desktop Chromium), the button opens the browser's install dialog. Otherwise it opens a sheet with the steps: on iOS "Share → Add to Home Screen" (Safari has no install dialog), on other browsers the browser menu, without https the note that install needs https. The button is gone once installed (`appinstalled`).

## Offline

Shell: yes. API: no. First visit without network: fail (acceptable).

## Edge cases

- SW update: prompt "Update" on next launch; do not break the mutation queue.
- iOS: Add to Home Screen; camera later needs that for some versions — document in app More → Help.

## GOOD

Opens as a standalone app, dark, lime accent, Scan is home, survives airplane mode for chrome.

## DONE

- [ ] Manifest + SW in production build
- [ ] Offline reload of `/scan` chrome (Playwright with offline)
- [ ] Nav matches KK-UI-02
- [ ] Go embed serves `index.html` for SPA routes
- [x] Install button in the top bar: offer, steps, gone when installed (`web/e2e/install.spec.ts`)
