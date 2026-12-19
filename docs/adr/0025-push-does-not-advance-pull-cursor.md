# 0025 — A push does not advance the pull cursor

Status: accepted (2026-12-19). Changes KK-SYNC-03. Issues: #87, #89.

## Context

A client that last pulled cursor C could push a local edit after another client committed C+1. The push response reported the global server cursor C+2. Saving that as the client's read cursor before pulling skipped the other client's C+1 forever, making existing server items invisible on that device.

## Decision

Treat push `cursor` as server progress metadata, not as a read acknowledgement. The client advances its stored replica cursor only from a successfully applied snapshot/pull page. The normal push-then-pull sequence remains unchanged, including conflict handling and pagination.

## Consequences

Concurrent rows below a push response cursor are downloaded by the following pull. Existing replicas with a too-high cursor repair once from one complete, consistent snapshot. The browser stores downloaded base rows separately from its visible working copy; base, projection, cursor, and the IndexedDB repair marker commit atomically without overwriting queued edits. No localStorage marker, site-data reset, or production database rewrite is used.
