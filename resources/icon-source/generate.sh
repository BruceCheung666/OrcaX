#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/icon.iconset"
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON resources/icon-source/generate.mjs "$work/icon.iconset"
iconutil -c icns "$work/icon.iconset" -o resources/build/icon.icns
