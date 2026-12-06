#!/usr/bin/env bash
# Create and verify a consistent SQLite backup (safe while the server is running).
set -euo pipefail
source "$(dirname "$0")/_common.sh"
cd "$ROOT/backend" && "$PY" -m app.server --backup
