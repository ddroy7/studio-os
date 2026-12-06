# shellcheck shell=bash
# Shared helpers for the Dialogue Studio OS shell scripts (macOS / Linux development installs).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/.venv/bin/python"
export DSOS_DATA_DIR="${DSOS_DATA_DIR:-$ROOT/.data}"
LOG_DIR="$DSOS_DATA_DIR/logs"
mkdir -p "$LOG_DIR"
