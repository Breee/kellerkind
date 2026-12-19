# 0023 — Resolvable photo uploads and a larger original-input limit

Status: accepted (2026-12-18). Changes F13-02 and [KK-SYNC-06](../spec/sync.md); adds F17-10. Issue: #85.

## Context

A failed photo byte upload stopped every mutation push, discarded the server response, and offered no recovery. Missing local blobs were skipped silently. The 8 MiB original-input limit also rejected common modern phone images even though ingest normally downscales them before upload.

## Options considered

- Keep the existing bytes-first stop and only improve the global error: simple, but unrelated edits remain blocked and the user cannot resolve the photo.
- Automatically drop rejected photo mutations: avoids blocking but can silently lose local photos or references.
- Keep blocked photos and their references local, continue independent mutations, and offer explicit per-photo recovery.

## Decision

Store a sanitized diagnostic for every blocked local-only photo. The pending queue offers Retry, Replace, and confirmed Discard. Replace keeps the photo ID and rewrites its queued payload; Discard clears affected box/item references before the photo tombstone. Each transformation commits its rows and queue changes in one IndexedDB transaction. Independent valid mutations continue syncing while affected references wait.

Raise only the original-input cap to 64 MiB. Local ingest still downscales to 1600 px, encodes JPEG at quality 75, and strips EXIF; the independently validated processed upload remains at most 8 MiB. HEIC and other unsupported formats still fail explicitly before local storage.

Diagnostics may contain the request ID, HTTP status/code, server message, photo ID and SHA-256. They never contain credentials, headers, or image bytes. Server rejection logs use the same fields and reason.

## Consequences

A damaged or unsupported photo needs a user decision rather than disappearing or blocking the household's other work. Large camera originals need more transient browser memory during decoding, but local and server stored/uploaded JPEG bounds do not change.
