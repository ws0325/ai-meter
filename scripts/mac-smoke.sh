#!/bin/bash
# Verify the mounted Apple silicon DMG using an isolated profile.
set -euo pipefail
cd "$(dirname "$0")/.."
arch="${1:-$(uname -m)}"
[[ "$arch" == arm64 ]] || { echo 'Apple silicon is required'; exit 1; }
version="$(plutil -extract CFBundleShortVersionString raw mac/Info.plist)"
prefix="release/Argus-AI-Usage-$version-macOS"
stage="$(mktemp -d)"
mounted=0
cleanup() {
  if [[ "$mounted" == 1 ]]; then
    hdiutil detach -quiet "$stage/disk" || return 1
  fi
  rm -rf "$stage"
}
trap cleanup EXIT

verify() {
  local app="$1/Argus AI Usage.app"
  local runtime="$app/Contents/MacOS/node"
  local main="$app/Contents/MacOS/Argus AI Usage"
  codesign --verify --all-architectures --deep --strict "$app"
  [[ "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" == "$version" ]]
  for exe in "$main" "$runtime"; do
    [[ "$(lipo -archs "$exe")" == arm64 ]]
  done
  [[ "$(arch "-$arch" "$runtime" -p "require('node:sqlite').DatabaseSync && process.arch")" == arm64 ]]
  arch "-$arch" "$runtime" scripts/smoke.mjs "$main" --fixture "--arch=$arch"
  arch "-$arch" "$runtime" scripts/device-pair.mjs "$app/Contents/Resources/dist/server.mjs"
}
echo "Checking Apple silicon DMG"
hdiutil verify -quiet "$prefix-arm64.dmg"
mkdir "$stage/disk"
hdiutil attach -quiet -readonly -nobrowse -noautoopen -mountpoint "$stage/disk" "$prefix-arm64.dmg"
mounted=1
[[ "$(readlink "$stage/disk/Applications")" == /Applications ]]
verify "$stage/disk"
