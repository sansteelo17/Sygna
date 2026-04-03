#!/bin/zsh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

if [ -s "$HOME/.nvm/nvm.sh" ]; then
  source "$HOME/.nvm/nvm.sh"
  nvm use 22 >/dev/null
fi

cd "$REPO_ROOT"

: "${VITE_API_BASE_URL:=}"
export VITE_API_BASE_URL

exec npm run build --workspace @sygna/dashboard
