---
status: accepted
date: 2026-11-29
deciders: bree
---

# 04. Offline-first: IndexedDB replica + mutation sync

## Context

Cellars often have no radio. Inventory must keep working. Devices must converge later.

## Decision

Full inventory replica in IndexedDB. Local writes append to a mutation queue and apply immediately. On reconnect: upload photos, push mutations, pull `server_seq`. Login/setup/passkey/TOTP still need the network.

## Consequences

First visit cannot be fully offline. Stolen-device replica is readable ([security.md](../spec/security.md) KK-SEC-09). Library choice is a PoC, not this ADR.
