#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "== npm install =="
npm install --no-audit --no-fund

echo "== build (includes local wasm copy) =="
npm run build

echo "== generate fake camera videos (normal + dim) =="
npm run generate:fixture

echo "== playwright chromium =="
npx playwright test

echo "POC 03: ALL TESTS PASSED"
