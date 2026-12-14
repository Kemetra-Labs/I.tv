#!/bin/sh
# Builds the LG webOS package from a clean staging folder.
# Needs the webOS CLI: npm install -g @webos-tools/cli
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAGE="$ROOT/dist/webos-app"
command -v ares-package >/dev/null 2>&1 || { echo "ares-package not found. Install it with: npm install -g @webos-tools/cli"; exit 1; }
sh "$ROOT/scripts/stage.sh" "$STAGE"
cp "$ROOT/appinfo.json" "$STAGE/"
ares-package "$STAGE" -o "$ROOT/dist"
ls -l "$ROOT"/dist/*.ipk
