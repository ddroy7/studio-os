# shellcheck shell=bash
# Shared helpers for the Studio OS shell scripts (macOS / Linux development installs).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/.venv/bin/python"
export STUDIOOS_DATA_DIR="${STUDIOOS_DATA_DIR:-$ROOT/.data}"
LOG_DIR="$STUDIOOS_DATA_DIR/logs"
mkdir -p "$LOG_DIR"
