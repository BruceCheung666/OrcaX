#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/icon.iconset"
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON resources/icon-source/generate.mjs "$work/icon.iconset"
iconutil -c icns "$work/icon.iconset" -o resources/build/icon.icns

# Committed because the macOS packaging runners' default Xcode cannot compile .icon files.
CATALOG_DIR="$work/catalog"
mkdir -p "$CATALOG_DIR"
xcrun actool \
  --compile "$CATALOG_DIR" \
  --platform macosx \
  --minimum-deployment-target 13.4 \
  --app-icon icon \
  --output-partial-info-plist "$CATALOG_DIR/partial.plist" \
  "resources/icon-source/icon.icon" >/dev/null
cp "$CATALOG_DIR/Assets.car" "resources/build/Assets.car"
echo "  -> resources/build/Assets.car"
