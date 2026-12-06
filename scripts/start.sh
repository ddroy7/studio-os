#!/usr/bin/env bash
# Start the server in the background (localhost only unless LAN was enabled by an administrator).
set -euo pipefail
source "$(dirname "$0")/_common.sh"
cd "$ROOT/backend"
if "$PY" -m app.server --status >/dev/null 2>&1; then
  echo "Already running."; "$PY" -m app.server --status; exit 0
fi
nohup "$PY" -m app.server "$@" >>"$LOG_DIR/server.out" 2>&1 &
for _ in $(seq 1 40); do
  if "$PY" -m app.server --status >/dev/null 2>&1; then
    "$PY" -m app.server --status; exit 0
  fi
  sleep 0.5
done
echo "Server did not start; see $LOG_DIR/server.out" >&2
exit 1
