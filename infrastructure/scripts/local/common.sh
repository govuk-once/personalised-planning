# shellcheck shell=bash

INFRASTRUCTURE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

load_settings() {
  local tsx="$INFRASTRUCTURE/node_modules/.bin/tsx"
  local settings

  if [[ ! -x "$tsx" ]]; then
    echo "Run make local-setup first" >&2
    exit 2
  fi

  settings=$("$tsx" --tsconfig "$INFRASTRUCTURE/tsconfig.json" \
    "$INFRASTRUCTURE/local/shell-settings.ts") || exit 2
  eval "$settings"
}
