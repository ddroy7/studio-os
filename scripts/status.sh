#!/usr/bin/env bash
source "$(dirname "$0")/_common.sh"
cd "$ROOT/backend" && "$PY" -m app.server --status
