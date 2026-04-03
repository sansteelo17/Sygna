#!/bin/zsh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST_DIR="${SYGNA_DASHBOARD_DIST_DIR:-$REPO_ROOT/apps/dashboard/dist}"
HOST="${SYGNA_DASHBOARD_BIND_HOST:-127.0.0.1}"
PORT="${SYGNA_DASHBOARD_PORT:-4173}"

if [ ! -d "$DIST_DIR" ]; then
  echo "Dashboard build not found at $DIST_DIR. Run ./scripts/build-dashboard.sh first." >&2
  exit 1
fi

exec python3 -m http.server "$PORT" --bind "$HOST" --directory "$DIST_DIR"
