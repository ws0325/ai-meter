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
bash scripts/sparkle.sh "$stage/sparkle"

version="$(plutil -extract CFBundleShortVersionString raw mac/Info.plist)"
[[ "$version" == "$(node -p 'require("./package.json").version')" ]] || { echo 'Version mismatch'; exit 1; }
prefix="QuotaWink-$version-macOS"
arch=arm64
node scripts/runtimes.mjs darwin-arm64 "$stage/$arch"
swiftc -parse-as-library -swift-version 5 -target "$arch-apple-macos14.0" -O \
  -F "$stage/sparkle" -framework Sparkle -Xlinker -rpath -Xlinker '@executable_path/../Frameworks' \
  -framework WebKit -framework AppKit mac/App.swift mac/Dashboard*.swift mac/DriveStatus.swift mac/Status.swift mac/OneReset.swift mac/Localization.swift mac/Island*.swift -o "$stage/$arch/QuotaWink"
echo "Compiled $arch"

resources="$stage/Resources"
mkdir -p "$resources" "$stage/AppIcon.iconset"
cp "$stage/arm64/LICENSE" "$resources/Node-LICENSE.txt"
cp LICENSE "$resources/LICENSE.txt"
cp "$stage/sparkle/LICENSE" "$resources/Sparkle-LICENSE.txt"
cp mac/CommandLabels.zsh mac/Claude*.command mac/CodexLogin.command mac/GeminiLogin.command mac/GitHubLogin.command docs/THIRD_PARTY.md "$resources/"
cp mac/CodexIsland-MIT.txt "$resources/"
cp i18n/catalog.json shared/accents.json shared/officialNames.json "$resources/"
cp -R dist "$resources/"
node scripts/mac-icons.mjs "$resources"
for w in 16 32 128 256 512; do
  for scale in 1 2; do
    pixels=$((w * scale))
    suffix=""
    if [[ $scale == 2 ]]; then suffix="@2x"; fi
    source=design/brand/app-icon.svg
    if (( pixels <= 32 )); then source=design/brand/app-icon-small.svg; fi
    sips -s format png -z "$pixels" "$pixels" "$source" --out "$stage/AppIcon.iconset/icon_${w}x${w}${suffix}.png" >/dev/null
  done
done
iconutil -c icns "$stage/AppIcon.iconset" -o "$resources/AppIcon.icns"

# Keep Finder metadata out of the signed Apple silicon app.
app="$stage/$arch/QuotaWink.app"
mkdir -p "$app/Contents/MacOS"
mkdir -p "$app/Contents/Frameworks"
ditto --norsrc "$stage/sparkle/Sparkle.framework" "$app/Contents/Frameworks/Sparkle.framework"
cp mac/Info.plist "$app/Contents/"
ditto --norsrc "$resources" "$app/Contents/Resources"
cp "$stage/$arch/QuotaWink" "$stage/$arch/bin/node" "$app/Contents/MacOS/"
codesign --force --sign - "$app/Contents/MacOS/node"
codesign --force --sign - "$app"
codesign --verify --all-architectures --deep --strict "$app"
for binary in 'QuotaWink' node; do
  [[ "$(lipo -archs "$app/Contents/MacOS/$binary")" == arm64 ]]
done

mkdir "$stage/disk"
ditto --norsrc "$app" "$stage/disk/QuotaWink.app"
ln -s /Applications "$stage/disk/Applications"
dmg="$prefix-arm64.dmg"
hdiutil create -quiet -volname 'QuotaWink' -srcfolder "$stage/disk" -fs HFS+ -format UDZO "$stage/$dmg"
hdiutil verify -quiet "$stage/$dmg"
echo "Verified $dmg"
mv "$stage/$dmg" release/
if [[ "${ARGUS_ARCHIVES_ONLY:-0}" == 1 ]]; then exit 0; fi
incoming="$(mktemp -d .build/staged.XXXXXXXX)"
ditto --norsrc "$app" "$incoming/QuotaWink.app"
codesign --verify --all-architectures --deep "$incoming/QuotaWink.app"
swift mac/Install.swift "$incoming/QuotaWink.app" "release/QuotaWink.app"
if xattr -p com.apple.FinderInfo "release/QuotaWink.app" >/dev/null 2>&1; then
  xattr -d com.apple.FinderInfo "release/QuotaWink.app"
fi
codesign --verify --all-architectures --deep "release/QuotaWink.app"
