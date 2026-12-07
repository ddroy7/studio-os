#!/usr/bin/env bash
# Run backend and frontend automated tests.
set -euo pipefail
source "$(dirname "$0")/_common.sh"
unset STUDIOOS_DATA_DIR
(cd "$ROOT/backend" && "$PY" -m pytest -q)
export PATH="$ROOT/.tools/node/bin:$PATH"
(cd "$ROOT/frontend" && npm run typecheck && npm test)
