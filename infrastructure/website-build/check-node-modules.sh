#!/usr/bin/env bash

set -euo pipefail

if [[ -L node_modules/react ]]; then
  echo "node_modules is symlinked; Amplify cannot bundle it" >&2
  exit 1
fi

if [[ ! -d node_modules/react ]]; then
  echo "node_modules has no react: did pnpm install run?" >&2
  exit 1
fi
