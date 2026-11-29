---
status: accepted
date: 2026-11-29
deciders: bree
---

# 03. One household, several users

## Context

One installation could be single-user, one household, or multi-tenant.

## Decision

One household per process. Roles `admin` and `member`. All members read and write the same inventory. No tenant id on rows.

## Consequences

Simpler sync and RLS. Several families need several deployments. User admin is in v1 ([F03](../spec/features/F03-users.md)).
