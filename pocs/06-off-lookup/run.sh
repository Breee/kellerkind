#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "== versions =="
go version

echo "== build =="
go build ./...

echo "== tests =="
go test ./...

if [[ "${OFF_LIVE:-0}" == "1" ]]; then
  echo "== live lookup (OFF_LIVE=1) =="
  go test -run '^TestLive$' -v ./off
else
  echo "== live lookup skipped (set OFF_LIVE=1) =="
fi
