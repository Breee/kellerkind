---
status: accepted
date: 2026-11-29
deciders: bree
---

# 14. CSP allows WebAssembly compilation (`wasm-unsafe-eval`)

## Context

The scanner decodes QR codes and barcodes with `zxing-wasm` ([ADR 0012](0012-zxing-wasm-decoder.md)). Browsers refuse to compile WebAssembly under `script-src 'self'` (caveat C-02). PoC 02 did not see this because it ran without a CSP.

## Decision

`script-src 'self' 'wasm-unsafe-eval'`. This is the CSP source made for this case: it allows WebAssembly compilation and nothing else; JavaScript `eval` stays blocked. The wasm file is self-hosted, so `'self'` still limits where it can come from.

Accepted by the user on 2026-11-29 ("do what works best for this kind of app following best practices").

## Consequences

- Camera scanning works in the Go-served app.
- A script injection could also compile its own WebAssembly. It could already run JavaScript, so this adds little.
- Rejecting this ADR means a decoder without WebAssembly (slower, weaker in dim light) and a new PoC.
