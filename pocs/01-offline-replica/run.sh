#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "== versions =="
node -v
npm -v
go version

echo "== npm install =="
(cd web && npm install --no-audit --no-fund)

echo "== build web =="
(cd web && npm run build)

echo "== build stub =="
mkdir -p bin
go build -o bin/stub .

echo "== start stub on 127.0.0.1:8770 =="
LOG=./stub.log
./bin/stub > "$LOG" 2>&1 &
STUB_PID=$!
cleanup() {
  kill "$STUB_PID" 2>/dev/null || true
  wait "$STUB_PID" 2>/dev/null || true
}
trap cleanup EXIT

ready=0
for _ in $(seq 1 80); do
  if curl -fsS http://127.0.0.1:8770/api/debug/state > /dev/null 2>&1; then ready=1; break; fi
  if ! kill -0 "$STUB_PID" 2>/dev/null; then
    echo "stub exited early:"; cat "$LOG"; exit 1
  fi
  sleep 0.25
done
if [[ "$ready" != 1 ]]; then echo "stub not ready:"; cat "$LOG"; exit 1; fi

echo "== playwright chromium =="
(cd web && npx playwright test)

echo "POC 01: ALL TESTS PASSED"
