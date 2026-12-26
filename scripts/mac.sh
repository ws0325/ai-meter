#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build release
node scripts/licenses.mjs
if [[ "$(uname -m)" != arm64 ]]; then echo "此构建脚本面向 Apple Silicon。其他平台请运行 npm start"; exit 1; fi
if [[ ! -x .build/bin/node ]]; then
  curl --fail --location --silent --show-error https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-arm64.tar.gz -o .build/node.tgz
  echo 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14  .build/node.tgz' | shasum -a 256 -c -
  tar -xzf .build/node.tgz -C .build --strip-components=1 node-v24.24.0-darwin-arm64/bin/node node-v24.24.0-darwin-arm64/LICENSE
fi
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
app="$stage/AI Meter.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
swiftc -parse-as-library -swift-version 5 -target arm64-apple-macos14.0 -O -framework WebKit -framework AppKit mac/App.swift mac/Status.swift -o "$app/Contents/MacOS/AI Meter"
cp .build/bin/node "$app/Contents/MacOS/node"
cp .build/LICENSE "$app/Contents/Resources/Node-LICENSE.txt"
cp mac/Claude*.command mac/CodexLogin.command "$app/Contents/Resources/"
for icon in claude codex; do
  sed -e 's/="1em"/="96"/g' -e 's/ style="flex:none;line-height:1"//' "node_modules/@lobehub/icons-static-svg/icons/$icon-color.svg" > "$stage/$icon.svg"
  sips -s format png -z 96 96 "$stage/$icon.svg" --out "$app/Contents/Resources/$icon.png" >/dev/null
done
cp mac/Info.plist "$app/Contents/"
cp -R dist "$app/Contents/Resources/"
mkdir -p .build/AppIcon.iconset
sips -s format png -z 1024 1024 public/mark.svg --out .build/icon.png >/dev/null
for w in 16 32 128 256 512;do
  sips -z "$w" "$w" .build/icon.png --out ".build/AppIcon.iconset/icon_${w}x${w}.png" >/dev/null
  sips -z "$((w*2))" "$((w*2))" .build/icon.png --out ".build/AppIcon.iconset/icon_${w}x${w}@2x.png" >/dev/null
done
iconutil -c icns .build/AppIcon.iconset -o "$app/Contents/Resources/AppIcon.icns"
if [[ -f docs/THIRD_PARTY.md ]];then cp docs/THIRD_PARTY.md "$app/Contents/Resources/";fi
codesign --force --sign - "$app/Contents/MacOS/node"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"

# Archive the verified private staging copy before a sync provider can attach Finder metadata.
version="$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")"
archive="AI-Meter-$version-macOS-arm64.zip"
ditto -c -k --norsrc --keepParent "$app" "$stage/$archive"
ditto -x -k --norsrc "$stage/$archive" "$stage/check"
codesign --verify --deep --strict "$stage/check/AI Meter.app"
mv "$stage/$archive" "release/$archive"

incoming="$(mktemp -d .build/staged.XXXXXXXX)"
ditto --norsrc "$app" "$incoming/AI Meter.app"
codesign --verify --deep "$incoming/AI Meter.app"
swift mac/Install.swift "$incoming/AI Meter.app" "release/AI Meter.app"
rm -rf "$incoming"
if xattr -p com.apple.FinderInfo "release/AI Meter.app" >/dev/null 2>&1; then
  xattr -d com.apple.FinderInfo "release/AI Meter.app"
fi
codesign --verify --deep "release/AI Meter.app"
