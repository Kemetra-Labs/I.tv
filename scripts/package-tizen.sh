#!/bin/sh
# Builds the Samsung Tizen .wgt from a clean staging folder.
# Needs Tizen Studio's CLI (tizen) and a Samsung certificate profile that includes your TV's DUID:
#   ITV_TIZEN_PROFILE=<profile name> npm run package:tizen
# Without them, the staged folder is still produced in dist/tizen-app for Tizen Studio to import.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAGE="$ROOT/dist/tizen-app"
sh "$ROOT/scripts/stage.sh" "$STAGE"
cp "$ROOT/tizen/config.xml" "$STAGE/"
# Zezo T.V launcher icon, 512 x 423 (drawn by scripts/brand/build.js); config.xml points at icon.png.
cp "$ROOT/assets/tizen-icon.png" "$STAGE/icon.png"
if ! command -v tizen >/dev/null 2>&1; then
  echo "Staged Tizen app in $STAGE"
  echo "The tizen CLI is not installed, so no signed .wgt was built. See docs/INSTALL.md (Samsung)."
  exit 0
fi
if [ -z "$ITV_TIZEN_PROFILE" ]; then
  echo "Set ITV_TIZEN_PROFILE to your Samsung certificate profile name (Tizen Studio > Certificate Manager)."
  exit 1
fi
tizen package -t wgt -s "$ITV_TIZEN_PROFILE" -- "$STAGE"
mv "$STAGE"/*.wgt "$ROOT/dist/" && ls -l "$ROOT"/dist/*.wgt
