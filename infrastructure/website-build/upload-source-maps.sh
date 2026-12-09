#!/usr/bin/env bash

set -euo pipefail

RELEASE=$(git rev-parse HEAD)

bash scripts/upload-source-maps.sh "$SOURCE_MAPS_BUCKET" "$RELEASE"
