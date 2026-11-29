---
status: accepted
date: 2026-11-29
deciders: bree
---

# 13. idb wraps the IndexedDB replica

## Context

The offline replica and the mutation queue live in IndexedDB ([sync.md](../spec/sync.md)). PoC [01](../../pocs/01-offline-replica/README.md) compared `idb` 8.0.4 and `dexie` 4.4.7, with `vite-plugin-pwa` 2.0.0 and `workbox-window` 7.4.1 for the service worker.

## Decision

`idb` 8.0.4. A replica write and its queue entry go into one explicit IndexedDB transaction. Screens read through `useSyncExternalStore`; a `BroadcastChannel` tells other tabs about changes. Web Locks make sure only one tab syncs at a time. The service worker comes from `vite-plugin-pwa` with an update prompt.

## Consequences

- Small dependency, no hidden transaction scope; live queries are our own code.
- The server answers `applied` for every acknowledged mutation, duplicates included, so the queue drains after a replay.
- The client applies pull rows in `server_seq` order.
- Proven in Chromium only. iOS storage eviction, install and standalone relaunch, and real radio loss are still to be checked on a real phone.
- Playwright cannot route service worker update requests, so the update prompt is proven with a stub-served changed `sw.js`, not with a second build.
