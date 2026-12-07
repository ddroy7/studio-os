#!/usr/bin/env bash
# One-time developer/local setup: Python environment, frontend build, database migrations.
# Safe to re-run. Never deletes or resets an existing database.
set -euo pipefail
source "$(dirname "$0")/_common.sh"
cd "$ROOT"
PYTHON_BIN="${PYTHON_BIN:-python3}"
"$PYTHON_BIN" -c 'import sys; assert sys.version_info >= (3, 11), "Python 3.11+ required"'
[ -x "$PY" ] || "$PYTHON_BIN" -m venv .venv
"$PY" -m pip install --upgrade pip >/dev/null
"$PY" -m pip install -r backend/requirements.txt
if command -v npm >/dev/null 2>&1 || [ -x "$ROOT/.tools/node/bin/npm" ]; then
  export PATH="$ROOT/.tools/node/bin:$PATH"
  (cd frontend && npm ci && npm run build)
else
  echo "Node.js 20+ not found: frontend not rebuilt (an existing frontend/dist is used if present)." >&2
fi
(cd backend && "$PY" -m app.server --migrate-only)
echo
echo "Setup complete. Start with: scripts/start.sh  →  http://127.0.0.1:8780"
echo "Data folder: $STUDIOOS_DATA_DIR"
