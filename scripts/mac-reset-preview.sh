#!/bin/bash
# Only a synthetic window in this process is captured. No service, network or real profile.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/mac-reset
stage="$(mktemp -d "$PWD/.build/reset-preview.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
export TMPDIR="$stage/"
app="$stage/One Reset Preview.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources" "$stage/i18n"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.argus.resetpreview</string>
<key>CFBundleExecutable</key><string>Preview</string>
<key>CFBundleName</key><string>One Reset Preview</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSBackgroundOnly</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
cp i18n/catalog.json "$stage/i18n"
node scripts/mac-icons.mjs "$app/Resources"
swiftc -warnings-as-errors -swift-version 5 -parse-as-library -D ISLAND_TESTS -target "$(uname -m)-apple-macos14.4" \
  mac/Localization.swift mac/Status.swift mac/DashboardTheme.swift mac/OneReset.swift mac/Island*.swift mac/Tests/ResetPreview.swift -o "$app/MacOS/Preview"
out="$PWD/.build/mac-reset"
(cd "$stage" && "$app/MacOS/Preview" "$out")
