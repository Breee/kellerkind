---
status: accepted
date: 2026-11-29
deciders: bree
---

# 05. Blank codes and per-box labels

## Context

Labels can be printed blank in advance (cellar, no printer) or after creating a box.

## Decision

Both. Codes exist without a box (stock). First scan of stock creates the box. Creating a box in the app allocates a code and can print one label.

## Consequences

`codes` is its own entity. Print sheets of 24. Payload `{BASE_URL}/b/{code}`.
