#!/bin/bash
# Verify the distributed ZIPs and read-only DMG with clean throwaway profiles.
set -euo pipefail
cd "$(dirname "$0")/.."
arch="${1:-$(uname -m)}"
case "$arch" in
  arm64) variant=arm64 ;;
  x86_64) variant=x64 ;;
  *) echo 'Unsupported architecture'; exit 1 ;;
esac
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
    if [[ "$2" == Universal ]]; then
      lipo "$exe" -verify_arch arm64
      lipo "$exe" -verify_arch x86_64
    else
      [[ "$(lipo "$exe" -archs)" == "$arch" ]]
    fi
  done
  [[ "$(arch "-$arch" "$runtime" -p "require('node:sqlite').DatabaseSync && process.arch")" == "$variant" ]]
  arch "-$arch" "$runtime" scripts/smoke.mjs "$main" --fixture "--arch=$arch"
  arch "-$arch" "$runtime" scripts/device-pair.mjs "$app/Contents/Resources/dist/server.mjs"
}
for name in "$variant" Universal; do
  echo "Checking $name ZIP on $arch"
  ditto -x -k --norsrc "$prefix-$name.zip" "$stage/$name"
  verify "$stage/$name" "$name"
done
echo "Checking Universal DMG on $arch"
hdiutil verify -quiet "$prefix-Universal.dmg"
mkdir "$stage/disk"
hdiutil attach -quiet -readonly -nobrowse -noautoopen -mountpoint "$stage/disk" "$prefix-Universal.dmg"
mounted=1
[[ "$(readlink "$stage/disk/Applications")" == /Applications ]]
verify "$stage/disk" Universal
