#!/usr/bin/env bash
# Stop the server gracefully (SIGTERM). Data is never deleted.
set -euo pipefail
source "$(dirname "$0")/_common.sh"
PID="$(cat "$STUDIOOS_DATA_DIR/server.pid" 2>/dev/null || true)"
if [ -z "$PID" ] || ! kill -0 "$PID" 2>/dev/null; then echo "Not running."; exit 0; fi
kill -TERM "$PID"
for _ in $(seq 1 20); do kill -0 "$PID" 2>/dev/null || { echo "Stopped."; exit 0; }; sleep 0.5; done
echo "Server is still shutting down (pid $PID)." >&2; exit 1
