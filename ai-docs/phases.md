# Phases

Every issue has exactly one phase. Features: `docs/spec/features/`.

| Phase | Goal | Features |
|---|---|---|
| 1 | Specification and ADRs. No product code. | this spec (#1) |
| 2 | Runnable binary: PWA shell, auth (setup, passkey, TOTP, sessions), i18n, account, user admin. PoCs 01 and 05. | F01 F02 F03 F04 F05 |
| 3 | Inventory offline: sections, locations, boxes, QR, scan, items, sync UI. PoCs 01, 02. | F06 F07 F08 F09 F10 F11 F17 |
| 4 | Rich items: expiry, photos, barcodes, search, print. PoCs 03, 04, 06. | F12 F13 F14 F15 F16 |
| 5 | Ship: Docker, Helm, CI, backup, hardening, compaction optional. | F18 |

Phase 1 is done when #1 is closed.

Do not start a later-phase feature before its PoCs in [docs/spec/pocs.md](../docs/spec/pocs.md) have a README result.
