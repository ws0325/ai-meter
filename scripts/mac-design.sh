#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

# The fixture renderer has a separate identity, no updater and no service.
# ScreenCaptureKit's current-process-only API requires macOS 14.4 or later.
mkdir -p .build
stage="$(mktemp -d "$PWD/.build/mac-preview.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
export TMPDIR="$stage/"
app="$stage/Argus Preview.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.argus.preview</string>
<key>CFBundleName</key><string>Argus Preview</string>
<key>CFBundleExecutable</key><string>Preview</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSBackgroundOnly</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST

node scripts/windows-design.mjs --mac-snapshots
cp i18n/catalog.json "$app/Resources"
node scripts/mac-icons.mjs "$app/Resources"
sips -s format png -z 256 256 public/mark.svg --out "$app/Resources/preview-icon.png" >/dev/null
swiftc -warnings-as-errors -swift-version 5 -parse-as-library -D ISLAND_TESTS -target "$(uname -m)-apple-macos14.4" \
 mac/Dashboard*.swift mac/Localization.swift mac/Status.swift mac/OneReset.swift mac/Island*.swift mac/Tests/DashboardPreview.swift -o "$app/MacOS/Preview"
"$app/MacOS/Preview" "$PWD/.build/mac-design"
for locale in "" en/ ja/ ko/; do
  for view in 0 island compact minimum compact-island minimum-island welcome-smart welcome-live welcome-pinned; do
    test -s "$PWD/.build/mac-design/${locale}${view}.png"
  done
done
