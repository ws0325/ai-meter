#!/bin/bash
# Opt-in, because it briefly requests and returns keyboard focus.
set -euo pipefail
cd "$(dirname "$0")/.."
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
swiftc -warnings-as-errors -swift-version 5 -parse-as-library -target "$(uname -m)-apple-macos14.4" \
  mac/Dashboard{Theme,Window,Data,Model,Pages}.swift mac/Dashboard.swift mac/Localization.swift \
  mac/Tests/DashboardGlassTests.swift -o "$stage/GlassTests"
"$stage/GlassTests"
