#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "== versions =="
go version
node --version
npm --version
npx playwright --version

echo "== install =="
npm install --no-audit --no-fund

echo "== typecheck =="
npx tsc --noEmit

echo "== build frontend =="
npm run build

echo "== build server =="
mkdir -p .bin
go build -o .bin/server .

echo "== fixtures =="
node fixtures/make.mjs

echo "== playwright =="
npx playwright test
