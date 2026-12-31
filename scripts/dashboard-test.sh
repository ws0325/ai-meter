#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
swiftc -warnings-as-errors -parse-as-library -swift-version 5 -D ISLAND_TESTS -framework AppKit -framework WebKit \
  mac/Status.swift mac/Dashboard{AccountLogin,Theme,Data,Model,Pages,Reminders,Schedule}.swift mac/OneReset.swift mac/Localization.swift \
  mac/Island*.swift mac/Tests/{PreviewAlignment,DashboardTests}.swift -o "$stage/DashboardTests"
ARGUS_TEST_LANG=zh-Hans "$stage/DashboardTests"
