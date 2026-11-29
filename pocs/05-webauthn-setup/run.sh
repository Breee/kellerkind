#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

LOG=server.log
: > "$LOG"
SERVER_PID=""

cleanup() {
  if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "== build (CGO_ENABLED=0) =="
CGO_ENABLED=0 go build -o webauthn-poc .

echo "== start server =="
./webauthn-poc > "$LOG" 2>&1 &
SERVER_PID=$!

SETUP_URL=""
for _ in $(seq 1 100); do
  SETUP_URL=$(sed -n 's/.*SETUP_URL=\([^[:space:]]*\).*/\1/p' "$LOG" | head -1)
  if [[ -n "$SETUP_URL" ]]; then
    break
  fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "server exited before printing SETUP_URL:" >&2
    cat "$LOG" >&2
    exit 1
  fi
  sleep 0.1
done

if [[ -z "$SETUP_URL" ]]; then
  echo "server did not print SETUP_URL:" >&2
  cat "$LOG" >&2
  exit 1
fi
echo "SETUP_URL=$SETUP_URL"

echo "== playwright test =="
SETUP_URL="$SETUP_URL" BASE_URL="http://localhost:8765" npx playwright test
echo "PASS: setup link, one-time consumption, and discoverable login all verified"
