#!/usr/bin/env bash
# Builds release/Asset Inventory Setup <version>.exe (Windows x64).
# Needs: node/npm, makensis (NSIS 3), python3 with Pillow, curl, unzip.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
NODE_VERSION=${NODE_VERSION:-22.23.5}
STAGE="$PWD/release/stage"
CACHE="$PWD/release/cache"

rm -rf "$STAGE"; mkdir -p "$STAGE/app/scripts" "$STAGE/node" "$CACHE"

echo "== Building the web app"
npm run build --silent

echo "== Staging the app"
cp -r dist server package.json package-lock.json README.md UPDATE-1.1.0.md .env.example "$STAGE/app/"
cp scripts/*.js "$STAGE/app/scripts/"
(cd "$STAGE/app" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error)

echo "== Node.js $NODE_VERSION for Windows"
ZIP="node-v$NODE_VERSION-win-x64.zip"
if [ ! -f "$CACHE/$ZIP" ]; then
  curl -fsSL -o "$CACHE/$ZIP.part" "https://nodejs.org/dist/v$NODE_VERSION/$ZIP"
  curl -fsSL -o "$CACHE/SHASUMS256-$NODE_VERSION.txt" "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt"
  (cd "$CACHE" && grep " $ZIP\$" "SHASUMS256-$NODE_VERSION.txt" | sed "s/$ZIP/$ZIP.part/" | sha256sum -c -)
  mv "$CACHE/$ZIP.part" "$CACHE/$ZIP"
fi
unzip -q -j -o "$CACHE/$ZIP" "node-v$NODE_VERSION-win-x64/node.exe" "node-v$NODE_VERSION-win-x64/LICENSE" -d "$STAGE/node"

echo "== Icon"
python3 installer/make-icon.py "$STAGE/app.ico" "$STAGE/app.png"

echo "== Launcher and installer"
makensis -V2 -DVERSION="$VERSION" -DSTAGE="$STAGE" installer/launcher.nsi
OUT="$PWD/release/Asset Inventory Setup $VERSION.exe"
makensis -V2 -DVERSION="$VERSION" -DSTAGE="$STAGE" -DOUTFILE="$OUT" installer/installer.nsi
ls -la "$OUT"
