#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"

load_settings

set -a
. "$LOCAL_OUT/website.env"
set +a

export AWS_ACCESS_KEY_ID=local
export AWS_SECRET_ACCESS_KEY=local
unset AWS_SESSION_TOKEN

PNPM="$INFRASTRUCTURE/node_modules/.bin/pnpm"

exec "$PNPM" --dir "$INFRASTRUCTURE/../frontend" dev --hostname 127.0.0.1 --port "$WEBSITE_PORT"
