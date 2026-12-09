#!/usr/bin/env bash

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/common.sh"
. "$HERE/deploy.sh"

load_names main || exit 1
require_own_or_new
deploy_and_build

load_names previews || exit 1
require_own_or_new
deploy_and_build
