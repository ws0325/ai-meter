#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build release
node scripts/licenses.mjs
stage="$(mktemp -d)"
incoming=""
cleanup() {
  rm -rf "$stage"
  if [[ -n "$incoming" ]]; then rm -rf "$incoming"; fi
}
trap cleanup EXIT

version="$(plutil -extract CFBundleShortVersionString raw mac/Info.plist)"
[[ "$version" == "$(node -p 'require("./package.json").version')" ]] || { echo 'Version mismatch'; exit 1; }
prefix="AI-Meter-$version-macOS"
for arch in arm64 x86_64; do
  target=darwin-arm64
  if [[ "$arch" == x86_64 ]]; then target=darwin-x64; fi
  node scripts/runtimes.mjs "$target" "$stage/$arch"
  swiftc -parse-as-library -swift-version 5 -target "$arch-apple-macos14.0" -O \
    -framework WebKit -framework AppKit mac/App.swift mac/Status.swift mac/Island*.swift -o "$stage/$arch/AI Meter"
  echo "Compiled $arch"
done
cmp "$stage/arm64/LICENSE" "$stage/x86_64/LICENSE"
mkdir -p "$stage/Universal/bin"
for binary in 'AI Meter' bin/node; do
  lipo -create "$stage/arm64/$binary" "$stage/x86_64/$binary" -output "$stage/Universal/$binary"
done

resources="$stage/Resources"
mkdir -p "$resources" "$stage/AppIcon.iconset"
cp "$stage/arm64/LICENSE" "$resources/Node-LICENSE.txt"
cp LICENSE "$resources/LICENSE.txt"
cp mac/Claude*.command mac/CodexLogin.command mac/GitHubLogin.command docs/THIRD_PARTY.md "$resources/"
cp mac/CodexIsland-MIT.txt "$resources/"
cp -R dist "$resources/"
for icon in claude codex kimi qwen gemini opencode; do
  svg="$icon-color"
  if [[ "$icon" == opencode ]]; then svg="$icon"; fi
  sed -e 's/="1em"/="96"/g' -e 's/ style="flex:none;line-height:1"//' "node_modules/@lobehub/icons-static-svg/icons/$svg.svg" > "$stage/$icon.svg"
  # CoreSVG misreads compact SVG arc flags used by several provider marks.
  sed -i '' -E 's/ 0 ([01])([01])/ 0 \1 \2 /g' "$stage/$icon.svg"
  sips -s format png -z 96 96 "$stage/$icon.svg" --out "$resources/$icon.png" >/dev/null
done
sips -s format png -z 1024 1024 public/mark.svg --out "$stage/icon.png" >/dev/null
for w in 16 32 128 256 512; do
  sips -z "$w" "$w" "$stage/icon.png" --out "$stage/AppIcon.iconset/icon_${w}x${w}.png" >/dev/null
  sips -z "$((w*2))" "$((w*2))" "$stage/icon.png" --out "$stage/AppIcon.iconset/icon_${w}x${w}@2x.png" >/dev/null
done
iconutil -c icns "$stage/AppIcon.iconset" -o "$resources/AppIcon.icns"

# Assemble and verify all archives outside synced folders to avoid extra Finder metadata.
for variant in arm64 x64 Universal; do
  case "$variant" in
    arm64)    arch=arm64; expected=(arm64) ;;
    x64)      arch=x86_64; expected=(x86_64) ;;
    Universal) arch=Universal; expected=(arm64 x86_64) ;;
  esac
  app="$stage/$arch/AI Meter.app"
  mkdir -p "$app/Contents/MacOS"
  cp mac/Info.plist "$app/Contents/"
  ditto --norsrc "$resources" "$app/Contents/Resources"
  cp "$stage/$arch/AI Meter" "$stage/$arch/bin/node" "$app/Contents/MacOS/"
  codesign --force --sign - "$app/Contents/MacOS/node"
  codesign --force --sign - "$app"
  codesign --verify --all-architectures --deep --strict "$app"
  archive="$prefix-$variant.zip"
  ditto -c -k --norsrc --keepParent "$app" "$stage/$archive"
  check="$stage/check-$variant"
  ditto -x -k --norsrc "$stage/$archive" "$check"
  codesign --verify --all-architectures --deep --strict "$check/AI Meter.app"
  for binary in 'AI Meter' node; do
    for slice in "${expected[@]}"; do
      lipo "$check/AI Meter.app/Contents/MacOS/$binary" -verify_arch "$slice"
    done
  done
  echo "Verified $archive"
done

app="$stage/Universal/AI Meter.app"
mkdir "$stage/disk"
ditto --norsrc "$app" "$stage/disk/AI Meter.app"
ln -s /Applications "$stage/disk/Applications"
dmg="$prefix-Universal.dmg"
hdiutil create -quiet -volname 'AI Meter' -srcfolder "$stage/disk" -fs HFS+ -format UDZO "$stage/$dmg"
hdiutil verify -quiet "$stage/$dmg"
echo "Verified $dmg"
mv "$stage/$prefix-"*.zip "$stage/$dmg" release/
incoming="$(mktemp -d .build/staged.XXXXXXXX)"
ditto --norsrc "$app" "$incoming/AI Meter.app"
codesign --verify --all-architectures --deep "$incoming/AI Meter.app"
swift mac/Install.swift "$incoming/AI Meter.app" "release/AI Meter.app"
if xattr -p com.apple.FinderInfo "release/AI Meter.app" >/dev/null 2>&1; then
  xattr -d com.apple.FinderInfo "release/AI Meter.app"
fi
codesign --verify --all-architectures --deep "release/AI Meter.app"
