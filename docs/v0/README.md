# v0.dev look reference

Not app code. ADR [0007](../adr/0007-react-tanstack-shadcn.md): v0 is look only. The product SPA is Vite + TanStack, not this Next dump.

Source: `~/Downloads/kellerkind.zip` (2026-11-29). Issue [#2](https://github.com/Breee/kellerkind/issues/2).

## Keep (in this folder)

| File | Why |
|---|---|
| [kellerkind-app.tsx](kellerkind-app.tsx) | Eight screens + login, tokens, nav |
| [globals.css](globals.css) | Ink / lime CSS variables matching [ui.md](../spec/ui.md) KK-UI-01 |

Screens in the mock: Scan, Boxen, Suche, Details, Mehr, Verfallsdaten, Etiketten, Konto, Anmelden.

## Drop (do not vendor)

- Next.js 16, `@vercel/analytics`, Geist Pixel
- `components/landing/*` (generic SaaS ascii kit, unused)
- Full unused Radix/shadcn kit
- `public/storage-camping.png` (1.5 MB stock photo)

## Do not copy into the product

- Login line "Geschützt mit Ende-zu-Ende-Verschlüsselung" — replica E2E is a v1 non-goal
- Hardcoded household "Familie Weber" and `anna.weber@example.de`
- Codes like `KK-0248` — real codes are 10-char Crockford (`docs/spec/data-model.md`)
- Scan uses a Tag icon and tap-the-viewfinder demo — F10 is a real camera
- Print sheet is dotted fake QR — F09 needs real QR bytes
- German strings only — F04 is de+en

Match colour, type scale, bottom nav, and screen layout. Rebuild on the Wedwise stack after PoCs.
