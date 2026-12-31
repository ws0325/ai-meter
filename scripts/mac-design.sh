#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

# The fixture renderer has a separate identity, no updater and no service.
# ScreenCaptureKit's current-process-only API requires macOS 14.4 or later.
mkdir -p .build
stage="$(mktemp -d "$PWD/.build/mac-preview.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
export TMPDIR="$stage/"
app="$stage/QuotaWink Preview.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources"
cat > "$app/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.argus.preview</string>
<key>CFBundleName</key><string>QuotaWink Preview</string>
<key>CFBundleExecutable</key><string>Preview</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSBackgroundOnly</key><true/>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST

cp i18n/catalog.json shared/accents.json shared/officialNames.json "$app/Resources"
swiftc -warnings-as-errors -swift-version 5 -parse-as-library -target "$(uname -m)-apple-macos14.4" \
 mac/Dashboard{Theme,Window,Data,Model,Pages}.swift mac/Dashboard.swift mac/Localization.swift \
 mac/Tests/{PreviewAlignment,DashboardPreview}.swift -o "$app/MacOS/Preview"
failed=0
jobs=()
for locale in zh-Hans en ja ko; do
  dest="${ARGUS_DESIGN_OUTPUT:-$PWD/.build/mac-design}"
  if [[ "$locale" != "zh-Hans" ]]; then dest="$dest/$locale"; fi
  mkdir -p "$stage/$locale"
  (
    export TMPDIR="$stage/$locale/"
    node scripts/mac-preview.mjs "$app/MacOS/Preview" "$dest" --language="$locale" --scanning
    node scripts/mac-preview.mjs "$app/MacOS/Preview" "$dest" --language="$locale" --glass-matrix
  ) >"$stage/$locale.log" 2>&1 &
  jobs+=("$!")
done
for job in "${jobs[@]}"; do
  wait "$job" || failed=1
done
for locale in zh-Hans en ja ko; do
  echo "$locale"
  cat "$stage/$locale.log"
done
exit "$failed"
