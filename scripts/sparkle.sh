#!/bin/bash
# Download the vendor distribution once. Always verify the archive before use.
set -euo pipefail
cd "$(dirname "$0")/.."
version=2.11.1
expected=d1ab0b72bb04127d1bc3c530a65521a69399149c772d18937e4b5a18a73ade98
cache=.build/sparkle
archive="$cache/Sparkle-$version.tar.xz"
mkdir -p "$cache" "$1"
if [[ ! -f "$archive" ]]; then
  temp="$(mktemp "$cache/download.XXXXXXXX")"
  trap 'rm -f "$temp"' EXIT
  curl --fail --location --retry 3 --proto '=https' --proto-redir '=https' \
    "https://github.com/sparkle-project/Sparkle/releases/download/$version/Sparkle-$version.tar.xz" -o "$temp"
  [[ "$(shasum -a 256 "$temp" | cut -d' ' -f1)" == "$expected" ]] || exit 1
  mv "$temp" "$archive"
fi
[[ "$(shasum -a 256 "$archive" | cut -d' ' -f1)" == "$expected" ]] || { echo 'Sparkle digest mismatch' >&2; exit 1; }
tar -xJf "$archive" -C "$1" Sparkle.framework LICENSE bin
codesign --verify --all-architectures --deep --strict "$1/Sparkle.framework"
